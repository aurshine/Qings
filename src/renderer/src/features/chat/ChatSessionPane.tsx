import { prepareChatTurnContext } from './chat-turn-context';
import { useChatPosition } from './useChatPosition';
import { ReasoningSelect } from '../../components/ReasoningSelect';
import { getModelReasoningSetting, withModelReasoningSetting } from '../../../../shared/ai-settings';
import { Button, IconButton } from '../../components/ui/controls'
import './chat-workspace.css'
import { chatFailureMessage, isChatGPTUsageLimit, buildChatRequest } from './chat-request';
import { useChatSession } from './useChatSession';
import { useChatStream } from './useChatStream';
import type { useChatModel } from './useChatModel';
import { modelSelectionKey } from '../../modelProviders';
import { genId, normalizeLoadedSession, attachedChatImages, prepareUserTurn, turnReviewAnchors } from './chat-state'
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Feather, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import type { ChatImageAttachment, ChatMessage as ChatMessageType, ChatSession, ChatSessionMeta } from '../../global';
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants';
import { ChatMessage } from './ChatMessage';
import { TurnChanges } from './TurnChanges';
import { MentionInput, type ChatComposerSubmission, type ComposerDraft } from './MentionInput';
import type { ChatBodyPart } from '../../../../shared/app-contracts';
import { showError, showToast } from '../../utils/toastManager';
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants';
import { ModelSelect } from '../../components/ModelSelect';
import { ChatGPTUsageLink } from '../../components/ChatGPTUsageLink';
import { ChatTurnNavigator, type ChatTurnSummary } from './ChatTurnNavigator';
import PromptDialog from '../../components/PromptDialog';
import { ChatUsage } from './ChatUsage';
import { DropdownSelect } from '../../components/ui/DropdownSelect';
import { useChatSessionList } from './useChatSessionList';
import type { ChatDialogProps } from './ChatDialog';

const EMPTY_MESSAGES: ChatMessageType[] = [];

interface PaneProps extends Omit<ChatDialogProps, 'onActiveSessionChange' | 'onRunningChange'> {
  paneKey: string;
  initial: ChatSession;
  active: boolean;
  running: ChatSessionMeta[];
  modelState: ReturnType<typeof useChatModel>;
  report: (key: string, meta: ChatSessionMeta, running: boolean, retain: boolean) => void;
  select: (id: string) => void;
  creatingBranch?: string;
  createBranch: (id: string, point: string) => Promise<void>;
  deleted: (id: string) => void;
}

function PhaseElapsed({ start }: { start: number }) {
  const [seconds, setSeconds] = useState(() => Math.floor((performance.now() - start) / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.round((performance.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [start]);
  return seconds > 0 ? <span aria-hidden="true"> · {seconds} 秒</span> : null;
}

function CompanionSessions({ rootPath, session, running, onSelect }: {
  rootPath: string | null;
  session: ChatSession;
  running: ChatSessionMeta[];
  onSelect: (id: string) => void;
}) {
  const { sessions, runningIds } = useChatSessionList(rootPath, running);
  return <DropdownSelect compact label="切换会话" value={session.id} placeholder={session.title}
    options={sessions.map(item => ({ value: item.id, label: runningIds.has(item.id) ? '生成中 · ' + item.title : item.title }))} onChange={onSelect} />;
}

export const ChatSessionPane: React.FC<PaneProps> = ({
  rootPath,
  appSettings,
  onSettingsPatch,
  selectedTextContext = null,
  annotationBatch, onAnnotationBatchChange,
  variant = 'full',
  sessionCommand,
  initial, active, paneKey, running, report, select, createBranch, creatingBranch, deleted, modelState,
}) => {
  const isSidebar = variant === 'sidebar';
  const sessionState = useChatSession(rootPath, initial);
  const { session, sessionRef, setSession, startSession } = sessionState;
  const {
    pending, addPending, removePending, steeringRequestId, isStreaming, isSubmitting, sessionTokenUsage,
    beginRequest, finishRequest, isCurrentRequest, adoptRequestId, stopRequest,
  } = useChatStream(rootPath, sessionState);
  const selectedModel = useRef(modelState.activeModelSelection);
  if (!isStreaming) selectedModel.current = modelState.activeModelSelection;
  const activeModelSelection = selectedModel.current;
  const activeModelKey = activeModelSelection ? modelSelectionKey(activeModelSelection) : '';
  const { modelOptions, modelsLoading, handleModelChange } = modelState;
  const contextMatchesModel = !session.contextModel || (session.contextModel.provider === activeModelSelection?.provider
    && session.contextModel.model === activeModelSelection.model);
  const [draftText, setDraftText] = useState('');
  const [draftImages, setDraftImages] = useState<ChatImageAttachment[]>([]);
  const [draftBodyParts, setDraftBodyParts] = useState<ChatBodyPart[]>();
  const [draftResetKey, setDraftResetKey] = useState(0);
  const [renameTitleOpen, setRenameTitleOpen] = useState(false);
  const [branchBusy, setBranchBusy] = useState(false);
  const [sendingExtra, setSendingExtra] = useState(false);
  const extraRef = useRef(false);
  const branchBusyRef = useRef(false);
  const savedDraft = useRef<ComposerDraft | null>(null);
  const editingUserRef = useRef<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const editDraft = useMemo(() => React.createRef<ComposerDraft>(), [editingUserId]);
  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;
  const clearComposerDraft = () => {
    if (!editingUserId) savedDraft.current = null;
    editingUserRef.current = null;
    setEditingUserId(null);
    setDraftText('');
    setDraftImages([]);
    setDraftBodyParts(undefined);
    setDraftResetKey(key => key + 1);
  };
  const visibleMessages = active ? session.messages : EMPTY_MESSAGES;
  const userTurns = useMemo<ChatTurnSummary[]>(() => visibleMessages
    .filter(message => message.role === 'user')
    .map(message => ({ id: message.id, content: message.content, imageCount: message.images?.length ?? 0 })), [visibleMessages]);
  const { activeTurnId, showScrollToBottom, listRef, shouldAutoScrollRef, messageElementsRef, preserveVersionPosition, handleMessageListScroll, handleMessageListWheel, handleJumpToTurn, handleScrollToBottom } = useChatPosition(session, userTurns);
  const turns = useMemo(() => visibleMessages.filter(message => message.role === 'user' && !message.steeringId)
    .flatMap((message, index) => message.role === 'user' && message.requestId ? [{
      id: message.requestId, number: index + 1,
    }] : []), [visibleMessages]);
  const reviewAnchors = useMemo(() => turnReviewAnchors(visibleMessages), [visibleMessages]);
  const referenceMessages = useMemo(() => {
    const index = editingUserId ? visibleMessages.findIndex(message => message.id === editingUserId) : -1;
    return index >= 0 ? visibleMessages.slice(0, index) : visibleMessages;
  }, [visibleMessages, editingUserId]);
  const previousImages = useMemo(() => referenceMessages.flatMap(message => message.role === 'user' ? message.images ?? [] : []), [referenceMessages]);

  useEffect(() => {
    if (isSidebar || !active) setRenameTitleOpen(false);
  }, [isSidebar, active]);

  React.useLayoutEffect(() => {
    const { id, title, createdAt, updatedAt } = session;
    report(paneKey, { id, title, createdAt, updatedAt }, isStreaming,
      isStreaming || sendingExtra || branchBusy || sessionState.titling || !!savedDraft.current || !!editingUserId || !!pending.length);
  }, [active, paneKey, report, session.id, session.title, isStreaming, sendingExtra, branchBusy, sessionState.titling, editingUserId, pending.length]);

  React.useLayoutEffect(() => {
    if (active) {
      shouldAutoScrollRef.current = true;
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    }
  }, [active]);

  const lastJump = useRef<typeof sessionCommand>(undefined);
  React.useLayoutEffect(() => {
    if (!active || sessionCommand?.kind !== 'select' || !sessionCommand.messageId ||
        sessionCommand.sessionId !== session.id || lastJump.current === sessionCommand) return;
    lastJump.current = sessionCommand;
    const entry = messageElementsRef.current.get(sessionCommand.messageId);
    if (!entry) {
      showToast('info', '当前会话中找不到这条消息，请重新搜索');
      return;
    }
    shouldAutoScrollRef.current = false;
    entry.scrollIntoView({ behavior: 'instant', block: 'start' });
    entry.animate([{ backgroundColor: 'var(--aw-active-bg)' }, { backgroundColor: 'transparent' }], 1600);
  }, [active, sessionCommand, session.id]);

  useEffect(() => {
    if (sessionCommand?.kind === 'title' && sessionCommand.sessionId === sessionRef.current.id) {
      setSession(current => ({ ...current, title: sessionCommand.title }));
    }
  }, [sessionCommand]);

  const submitUserMessage = async (
    { text, mentions, images, bodyParts, annotations }: ChatComposerSubmission,
    baseSession: ChatSession,
    resolvedContextOverride?: string,
    replacingId = editingUserRef.current,
  ) => {
    const steering = isStreaming;
    if (steering && (!steeringRequestId || sessionRef.current.runPhase === 'stopping')) return;
    if (!rootPath) {
      showToast('warning', '请先打开项目');
      return;
    }
    if (!activeModelSelection?.provider || !activeModelSelection.model) {
      showToast('warning', '请先选择可用的 AI 模型');
      return;
    }

    const requestId = steering ? steeringRequestId : beginRequest();
    if (!requestId) return;

    let mentionContext: string;
    let submittedImages: ChatImageAttachment[];
    const editingIndex = replacingId ? baseSession.messages.findIndex(message => message.id === replacingId) : -1;
    const referenceMessages = editingIndex >= 0 ? baseSession.messages.slice(0, editingIndex) : baseSession.messages;
    try {
      ({ mentionContext, submittedImages } = await prepareChatTurnContext(mentions, images, referenceMessages, selectedTextContext, resolvedContextOverride, bodyParts));
    } catch (err) {
      if (!steering) {
        if (!finishRequest(requestId)) return;
        setSession(baseSession);
      }
      showError('解析引用上下文失败', err);
      return;
    }
    if (!isCurrentRequest(requestId)) return;
    if (replacingId && !steering) {
      try {
        baseSession = await window.electronAPI.chatForkBranch(rootPath, baseSession.id, replacingId);
      } catch (error) {
        if (!finishRequest(requestId)) return;
        setSession(baseSession);
        showError('创建版本失败', error);
        return;
      }
      if (!isCurrentRequest(requestId)) return;
      editingUserRef.current = null;
    }
    const attachedImageIds = images.map(image => image.assetId);
    const { session: nextSession, isFirstMessage } = prepareUserTurn({
      session: baseSession, text, annotations, images: submittedImages, context: mentionContext, bodyParts, attachedImageIds,
    });
    const submittedMessage = nextSession.messages.at(-1);
    if (submittedMessage?.role !== 'user') throw new Error('缺少用户输入');
    if (!steering) {
      submittedMessage.requestId = requestId;
      nextSession.runStatus = 'running';
      nextSession.runPhase = 'preparing';
      setSession(nextSession);
    }
    shouldAutoScrollRef.current = true;
    try {
      const pendingAssetIds = new Set(images.filter(image => !image.name).map(image => image.assetId));
      const uploaded = attachedChatImages(submittedMessage).filter(image => pendingAssetIds.has(image.assetId));
      if (uploaded?.length) {
        const savedAssets = await window.electronAPI.chatSaveAssets(rootPath, nextSession.id, uploaded);
        if (!savedAssets.success) throw new Error(savedAssets.error || '保存会话图片失败');
      }
      if (!isCurrentRequest(requestId)) return;
      const request = buildChatRequest({
        projectPath: rootPath, model: activeModelSelection, settings: appSettings, session: nextSession, requestId,
      });
      if (steering) {
        const id = submittedMessage.id;
        addPending({ requestId, message: { ...submittedMessage, steeringId: id } });
        try {
          await window.electronAPI.aiChatSteer({ projectPath: rootPath, sessionId: baseSession.id,
            requestId, id, input: request.input, inputMetadata: request.inputMetadata });
        } catch (error) {
          removePending(id);
          throw error;
        }
        if (isCurrentRequest(requestId)) setSession(previous => ({ ...previous, nextImageNumber: nextSession.nextImageNumber }));
        clearComposerDraft();
        return;
      }
      const result = await window.electronAPI.aiChat(request);

      if (!isCurrentRequest(requestId)) {
        if (result.stream) await window.electronAPI.aiChatAbort(result.requestId);
        return;
      }
      if (!result.stream) {
        if (!finishRequest(requestId)) return;
        const message = result.error?.message;
        showError(chatFailureMessage(message), message);
        setSession({ ...baseSession, runStatus: 'failed', runPhase: undefined,
          messages: isChatGPTUsageLimit(message) && message ? [...baseSession.messages, { id: genId(), role: 'error', message, timestamp: Date.now() }] : baseSession.messages });
      } else {
        if (!replacingId || editingUserId) clearComposerDraft();
        adoptRequestId(requestId, result.requestId);
        if (isFirstMessage) void startSession(nextSession, activeModelSelection)
          .catch(error => console.warn('[ChatDialog] initial session failed:', error));
      }
    } catch (err) {
      if (steering) {
        showError('追加失败，消息已保留在输入框', err);
        return;
      }
      if (!finishRequest(requestId)) return;
      showError('发送消息失败，请重试', err);
      setSession({ ...baseSession, runStatus: 'failed', runPhase: undefined });
    }
  };

  const handleSend = async (payload: ChatComposerSubmission) => {
    if (branchBusyRef.current || extraRef.current) return;
    if (isStreaming) {
      extraRef.current = true;
      setSendingExtra(true);
    }
    try { await submitUserMessage(payload, sessionRef.current); }
    finally {
      extraRef.current = false;
      setSendingExtra(false);
    }
  };

  const handleAbort = async () => {
    try {
      await stopRequest();
      showToast('info', '已停止生成');
    } catch (err) {
      console.error('[ChatDialog] abort failed:', err);
      showToast('error', '停止生成失败');
    }
  };

  const findRetryUserIndex = (messageId: string) => {
    const index = session.messages.findIndex(message => message.id === messageId);
    if (index < 0) return -1;
    if (session.messages[index].role === 'user') return index;
    for (let i = index - 1; i >= 0; i -= 1) {
      if (session.messages[i].role === 'user') return i;
    }
    return -1;
  };

  const changeBranch = async (action: () => Promise<void>) => {
    if (isStreaming || editingUserId || pending.length || branchBusyRef.current) return;
    branchBusyRef.current = true;
    setBranchBusy(true);
    try { await action(); }
    catch (error) { showError('切换分支失败', error); }
    finally { branchBusyRef.current = false; setBranchBusy(false); }
  };

  const handleRetryMessage = async (messageId: string) => changeBranch(async () => {
    const userMessage = session.messages[findRetryUserIndex(messageId)];
    if (!rootPath || !userMessage || userMessage.role !== 'user') return;
    await submitUserMessage(
      { text: userMessage.content, mentions: [], images: attachedChatImages(userMessage), bodyParts: userMessage.bodyParts },
      session,
      userMessage.resolvedContext ?? '',
      userMessage.id,
    );
  });

  const handleEditMessage = async (messageId: string) => changeBranch(async () => {
    const userMessage = session.messages.find(message => message.id === messageId && message.role === 'user');
    if (!rootPath || !userMessage || userMessage.role !== 'user') return;
    editingUserRef.current = userMessage.id;
    setEditingUserId(userMessage.id);
    setDraftText(userMessage.content);
    setDraftImages(attachedChatImages(userMessage));
    setDraftBodyParts(userMessage.bodyParts);
    setDraftResetKey(key => key + 1);
  });

  const handleSelectBranch = async (branchId: string, messageId: string) => changeBranch(async () => {
    if (!rootPath || branchId === session.leafId) return;
    const next = await window.electronAPI.chatSelectBranch(rootPath, session.id, branchId);
    if (rootPathRef.current !== rootPath) return;
    const index = userTurns.findIndex(turn => turn.id === messageId);
    const replacement = next.messages.filter(message => message.role === 'user')[index];
    if (replacement) preserveVersionPosition(messageId, replacement.id);
    setSession(normalizeLoadedSession(next));
    window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT, { detail: 'content' }));
  });

  const handleDeleteSession = async () => {
    if (branchBusyRef.current || isStreaming || !rootPath || !session.id) return;
    try {
      await window.electronAPI.chatDeleteSession(rootPath, session.id);
      window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT));
      deleted(session.id);
    } catch (error) { showError('删除会话失败', error); }
  };

  const handleRenameSession = async (rawTitle: string) => {
    if (!rootPath || !session.id) return;
    const title = rawTitle.trim();
    if (!title) return;
    try {
      const result = await window.electronAPI.chatUpdateSessionTitle(rootPath, session.id, title);
      if (!result.success) throw new Error(result.error || '修改会话标题失败');
      setRenameTitleOpen(false);
      setSession(current => current.id === session.id ? { ...current, title } : current);
      window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT));
      showToast('info', '会话标题已修改');
    } catch (error) {
      showError('修改会话标题失败', error);
    }
  };

  const phaseStarted = useMemo(() => performance.now(), [session.runStatus, session.runPhase]);
  if (!active) return null;

  const toolOccurrences = new Map<string, number>();
  const runStatusText = session.runStatus === 'running'
    ? { preparing: '准备请求', waiting_model: '等待模型响应', thinking: '模型思考中', generating: '生成回复', planning_tool: '生成工具调用',
        reading: '阅读资料', modifying: '修改资源', waiting_author: '等待作者', finalizing: '收尾中', stopping: '停止收尾中' }[session.runPhase ?? 'preparing']
    : session.runStatus && session.runStatus !== 'idle'
      ? { completed: '已完成', incomplete: '部分完成 · Skill 未完成', failed: '失败', stopped: '已停止', interrupted: '上次运行中断' }[session.runStatus]
      : undefined;
  return (
    <div className="chat-workspace flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden text-sm" data-variant={variant}
      data-new={!session.id && !session.messages.length || undefined}>
      <header className="chat-header">
        <div className="chat-header-identity">
          <MessageSquare size={16} className="aw-text-muted shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1">
              {isSidebar
                ? <div className="chat-session-control"><CompanionSessions rootPath={rootPath} session={session} running={running} onSelect={select} /></div>
                : <h2 className="truncate text-sm font-semibold">{session.title}</h2>}
              {!isSidebar && <IconButton label="修改当前会话标题" type="button" className="chat-header-action chat-rename-title" disabled={!session.id} onClick={() => setRenameTitleOpen(true)}><Pencil size={13} /></IconButton>}
            </div>
            {runStatusText && <div className="chat-run-status mt-0.5 text-xs aw-text-muted" role="status">任务：{runStatusText}
              {session.runStatus === 'running' && <PhaseElapsed key={session.runPhase} start={phaseStarted} />}
            </div>}
          </div>
        </div>
        <div className="chat-header-actions">
          {isSidebar
            ? <IconButton label="新建会话" type="button" disabled={!rootPath} onClick={() => select('')} className="chat-header-action"><Plus size={16} aria-hidden="true" /></IconButton>
            : <IconButton label="删除当前会话" className="chat-header-action chat-delete-session" disabled={!session.id || branchBusy || isStreaming} onClick={handleDeleteSession}><Trash2 size={15} /></IconButton>}
        </div>
      </header>

      {!isSidebar && <PromptDialog visible={renameTitleOpen} title="修改会话标题" defaultValue={session.title} placeholder={`最多 ${TITLE_MAX_LENGTH} 个字符`} maxLength={TITLE_MAX_LENGTH} onConfirm={value => void handleRenameSession(value)} onCancel={() => setRenameTitleOpen(false)} />}

      <div className="relative flex min-h-0 min-w-0 flex-1">
        <div
          ref={listRef}
          className={`chat-message-scrollbar min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 scroll-smooth sm:px-6 ${!isSidebar && userTurns.length ? 'chat-message-scrollbar-with-navigator' : ''}`}
          onScroll={handleMessageListScroll}
          onWheel={handleMessageListWheel}
          aria-live="polite"
          aria-label="对话内容"
        >
          {!session.id && !session.messages.length && <div className="chat-welcome">
            <Feather aria-hidden="true" />
            <h2>写作助手</h2>
          </div>}
          <div className="chat-timeline">
          {session.messages.map((message) => {
            let key = message.id;
            if (message.role === 'tool') {
              // The live message and the saved entry have distinct IDs for the same call.
              const occurrence = (toolOccurrences.get(message.toolCallId) ?? 0) + 1;
              toolOccurrences.set(message.toolCallId, occurrence);
              key = JSON.stringify([rootPath, session.id, message.toolCallId, occurrence]);
            }
            return (
              <div
                key={key}
                id={`chat-message-${message.id}`}
                ref={element => {
                  if (element) messageElementsRef.current.set(message.id, element);
                  else messageElementsRef.current.delete(message.id);
                }}
                className="chat-timeline-entry scroll-mt-6"
                data-role={message.role}
              >
                <ChatMessage
                  message={message}
                  creatingBranch={creatingBranch}
                  onBranchSession={point => void createBranch(session.id, point)}
                  onRetryMessage={handleRetryMessage}
                  onEditMessage={handleEditMessage}
                  actionsDisabled={isStreaming || branchBusy || !!pending.length || !!editingUserId}
                  onSelectVersion={handleSelectBranch}
                  loadReadPage={rootPath && session.id && message.role === 'tool' && (message.toolName === 'read' || message.toolName === 'subagent')
                    ? (index, offset, childCallId) => window.electronAPI.chatReadToolText(rootPath, session.id, message.toolCallId, index, offset, childCallId)
                    : undefined}
                />
                {message.role === 'error' && isChatGPTUsageLimit(message.message) && <ChatGPTUsageLink rootPath={rootPath} />}
                {reviewAnchors.has(message.id) && (
                  <div className="mt-3" data-turn-review>
                    <TurnChanges turns={turns} rootPath={rootPath!} requestId={reviewAnchors.get(message.id)!} themeId={appSettings.themeId} />
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </div>

        {showScrollToBottom && (
          <Button
            type="button"
            className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 py-2 text-xs [box-shadow:var(--aw-shadow-overlay)] transition-transform hover:-translate-y-0.5"
            style={{ borderColor: 'var(--aw-border)', backgroundColor: 'var(--aw-overlay-bg)' }}
            onClick={handleScrollToBottom}
          >
            <ArrowDown size={13} />最新消息
          </Button>
        )}

        {!isSidebar && (
          <ChatTurnNavigator
            key={session.id}
            turns={userTurns}
            activeId={activeTurnId}
            onJump={handleJumpToTurn}
          />
        )}
      </div>

      <MentionInput
        key={editingUserId ?? 'composer'}
        onCancelEdit={editingUserId ? clearComposerDraft : undefined}
        projectRef={rootPath}
        selectedTextContext={selectedTextContext}
        annotationBatch={annotationBatch} onAnnotationBatchChange={onAnnotationBatchChange}
        previousImages={previousImages}
        nextImageNumber={session.nextImageNumber ?? 1}
        disabled={isSubmitting || sendingExtra || branchBusy || !rootPath}
        pending={pending}
        steeringRequestId={steeringRequestId}
        canAppend={!!steeringRequestId && session.runPhase !== 'stopping'}
        onDiscardPending={removePending}
        onRestorePending={message => {
          savedDraft.current = null;
          setDraftText(message.content);
          setDraftImages(attachedChatImages(message).map(image =>
            previousImages.some(item => item.assetId === image.assetId) ? image : { ...image, name: '' }));
          setDraftBodyParts(message.bodyParts);
          setDraftResetKey(key => key + 1);
          removePending(message.id);
        }}
        isStreaming={isStreaming}
        savedDraft={editingUserId ? editDraft : savedDraft}
        draftText={draftText}
        draftResetKey={draftResetKey}
        draftImages={draftImages}
        draftBodyParts={draftBodyParts}
        onSend={handleSend}
        onAbort={handleAbort}
        footer={<ChatUsage key={`${rootPath}:${session.id}:${activeModelKey}`} usage={sessionTokenUsage} outputTokensPerSecond={session.outputTokensPerSecond}
          contextTokens={contextMatchesModel ? session.contextTokens : null}
          contextBreakdown={contextMatchesModel ? session.contextBreakdown : undefined}
          lastInputTokens={contextMatchesModel ? session.lastInputTokens : undefined}
          contextWindow={activeModelSelection?.contextWindow} />}
        controls={<>
          <div className="chat-model-control"><ModelSelect
            title="模型" value={activeModelKey} onChange={handleModelChange} disabled={isStreaming || modelOptions.length === 0}
            compact placeholder={modelsLoading ? '正在加载模型…' : '未配置模型'}
            options={modelOptions.map(option => ({ value: modelSelectionKey(option), label: option.label, provider: option.providerName, description: option.model }))}
          /></div>
          {activeModelSelection && activeModelSelection.thinkingLevels.length > 0 && onSettingsPatch && <div className="chat-reasoning-control"><ReasoningSelect
            compact shortLabel disabled={isStreaming}
            value={getModelReasoningSetting(appSettings, activeModelSelection.provider, activeModelSelection.model, activeModelSelection.thinkingLevels)}
            options={['auto', ...activeModelSelection.thinkingLevels]}
            onChange={setting => onSettingsPatch({ modelThinkingLevels: withModelReasoningSetting(appSettings, activeModelSelection.provider, activeModelSelection.model, setting) })}
          /></div>}
        </>}
      />
    </div>
  );
};
