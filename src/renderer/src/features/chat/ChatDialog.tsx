import type { OpenComparison } from '../../workbench/comparison'
import { prepareChatTurnContext } from './chat-turn-context';
import { useChatPosition } from './useChatPosition';
import { ReasoningSelect } from './ReasoningSelect';
import { getModelReasoningSetting, withModelReasoningSetting } from '../../../../shared/ai-settings';
import { Button, IconButton } from '../../components/ui/controls'
import './chat-workspace.css'
import { chatFailureMessage, isChatGPTUsageLimit, buildChatRequest } from './chat-request';
import { useChatSession } from './useChatSession';
import { useChatStream } from './useChatStream';
import { useChatModel } from './useChatModel';
import { modelSelectionKey } from '../../modelProviders';
import { genId, createEmptySession, normalizeLoadedSession, getMessageText, attachedChatImages, prepareUserTurn, turnReviewAnchors, type ChatSessionCommand } from './chat-state'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Feather, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import type { ChatImageAttachment, ChatMessage as ChatMessageType, ChatSession, SelectedTextContext } from '../../global';
import type { AppSettingsState } from '../../global';
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants';
import { ChatMessage } from './ChatMessage';
import { TurnChanges } from './TurnChanges';
import { MentionInput, type AnnotationAttachments, type ChatComposerSubmission } from './MentionInput';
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



export interface ChatDialogProps extends AnnotationAttachments {
  onCompare?: OpenComparison;
  rootPath: string | null;
  appSettings: AppSettingsState;
  onSettingsPatch?: (patch: Partial<AppSettingsState>) => void;
  selectedTextContext?: SelectedTextContext | null;
  variant?: 'full' | 'sidebar';
  sessionCommand?: ChatSessionCommand;
  onActiveSessionChange: (sessionId: string) => void;
}

function CompanionSessions({ rootPath, session, disabled, onSelect }: {
  rootPath: string | null;
  session: ChatSession;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  const { sessions } = useChatSessionList(rootPath);
  return <DropdownSelect compact label="切换会话" value={session.id} placeholder={session.title}
    disabled={disabled} options={sessions.map(item => ({ value: item.id, label: item.title }))} onChange={onSelect} />;
}

export const ChatDialog: React.FC<ChatDialogProps> = ({
  rootPath,
  appSettings,
  onSettingsPatch,
  selectedTextContext = null,
  annotationBatch, onAnnotationBatchChange,
  onCompare,
  variant = 'full',
  sessionCommand,
  onActiveSessionChange,
}) => {
  const isSidebar = variant === 'sidebar';
  const sessionState = useChatSession(rootPath);
  const { session, sessionRef, setSession, startSession } = sessionState;
  const { isStreaming, isSubmitting, sessionTokenUsage, beginRequest, finishRequest, isCurrentRequest, adoptRequestId, stopRequest } = useChatStream(rootPath, sessionState);
  const { modelOptions, activeModelSelection, activeModelKey, modelsLoading, handleModelChange } = useChatModel(appSettings, rootPath);
  const contextMatchesModel = !session.contextModel || (session.contextModel.provider === activeModelSelection?.provider
    && session.contextModel.model === activeModelSelection.model);
  const [draftText, setDraftText] = useState('');
  const [draftImages, setDraftImages] = useState<ChatImageAttachment[]>([]);
  const [draftBodyParts, setDraftBodyParts] = useState<ChatBodyPart[]>();
  const [draftResetKey, setDraftResetKey] = useState(0);
  const [renameTitleOpen, setRenameTitleOpen] = useState(false);
  const [branchBusy, setBranchBusy] = useState(false);
  const branchBusyRef = useRef(false);
  const sessionLoadRef = useRef<object | null>(null);
  const editingUserRef = useRef<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;
  const clearComposerDraft = useCallback(() => {
    editingUserRef.current = null;
    setEditingUserId(null);
    setDraftText('');
    setDraftImages([]);
    setDraftBodyParts(undefined);
    setDraftResetKey(key => key + 1);
  }, []);
  const userTurns = useMemo<ChatTurnSummary[]>(() => session.messages
    .filter(message => message.role === 'user')
    .map(message => ({ id: message.id, content: message.content, imageCount: message.images?.length ?? 0 })), [session.messages]);
  const { activeTurnId, showScrollToBottom, listRef, shouldAutoScrollRef, messageElementsRef, handleMessageListScroll, handleMessageListWheel, handleJumpToTurn, handleScrollToBottom } = useChatPosition(session, userTurns);
  const turns = useMemo(() => session.messages.filter(message => message.role === 'user')
    .flatMap((message, index) => message.requestId ? [{
      id: message.requestId, label: '第 ' + (index + 1) + ' 轮 · ' + getMessageText(message).trim().slice(0, 24),
    }] : []), [session.messages]);
  const reviewAnchors = useMemo(() => turnReviewAnchors(session.messages), [session.messages]);
  const referenceMessages = useMemo(() => {
    const index = editingUserId ? session.messages.findIndex(message => message.id === editingUserId) : -1;
    return index >= 0 ? session.messages.slice(0, index) : session.messages;
  }, [session.messages, editingUserId]);
  const previousImages = useMemo(() => referenceMessages.flatMap(message => message.role === 'user' ? message.images ?? [] : []), [referenceMessages]);

  useEffect(() => {
    if (isSidebar) setRenameTitleOpen(false);
  }, [isSidebar]);

  useEffect(() => {
    clearComposerDraft();
    shouldAutoScrollRef.current = true;
    setSession(createEmptySession());
  }, [clearComposerDraft, rootPath]);

  const submitUserMessage = async (
    { text, mentions, images, bodyParts, annotations }: ChatComposerSubmission,
    baseSession: ChatSession,
    resolvedContextOverride?: string,
    replacingId = editingUserRef.current,
  ) => {
    if (isStreaming) return;
    if (!rootPath) {
      showToast('warning', '请先打开项目');
      return;
    }
    if (!activeModelSelection?.provider || !activeModelSelection.model) {
      showToast('warning', '请先选择可用的 AI 模型');
      return;
    }

    const requestId = beginRequest();
    if (!requestId) return;

    let mentionContext: string;
    let submittedImages: ChatImageAttachment[];
    const editingIndex = replacingId ? baseSession.messages.findIndex(message => message.id === replacingId) : -1;
    const referenceMessages = editingIndex >= 0 ? baseSession.messages.slice(0, editingIndex) : baseSession.messages;
    try {
      ({ mentionContext, submittedImages } = await prepareChatTurnContext(mentions, images, referenceMessages, selectedTextContext, resolvedContextOverride, bodyParts));
    } catch (err) {
      if (!finishRequest(requestId)) return;
      setSession(baseSession);
      showError('解析引用上下文失败', err);
      return;
    }
    if (!isCurrentRequest(requestId)) return;
    if (replacingId) {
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
      setEditingUserId(null);
    }
    const attachedImageIds = images.map(image => image.assetId);
    const { session: nextSession, isFirstMessage } = prepareUserTurn({
      session: baseSession, text, annotations, images: submittedImages, context: mentionContext, bodyParts, attachedImageIds,
    });
    nextSession.runStatus = 'running';
    nextSession.runPhase = 'reading';
    const requestMessage = nextSession.messages.at(-1);
    if (requestMessage?.role === 'user') requestMessage.requestId = requestId;
    shouldAutoScrollRef.current = true;
    setSession(nextSession);
    try {
      const submittedMessage = nextSession.messages.at(-1);
      const pendingAssetIds = new Set(images.filter(image => !image.name).map(image => image.assetId));
      const uploaded = submittedMessage?.role === 'user' ? attachedChatImages(submittedMessage).filter(image => pendingAssetIds.has(image.assetId)) : [];
      if (uploaded?.length) {
        const savedAssets = await window.electronAPI.chatSaveAssets(rootPath, nextSession.id, uploaded);
        if (!savedAssets.success) throw new Error(savedAssets.error || '保存会话图片失败');
      }
      if (!isCurrentRequest(requestId)) return;
      if (isFirstMessage) {
        void startSession(nextSession, activeModelSelection)
          .catch(error => console.warn('[ChatDialog] initial session failed:', error));
      }
      const result = await window.electronAPI.aiChat(buildChatRequest({
        projectPath: rootPath!,
        model: activeModelSelection,
        settings: appSettings,
        session: nextSession,
        requestId,
      }));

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
        clearComposerDraft();
        adoptRequestId(requestId, result.requestId);
      }
    } catch (err) {
      if (!finishRequest(requestId)) return;
      showError('发送消息失败，请重试', err);
      setSession({ ...baseSession, runStatus: 'failed', runPhase: undefined });
    }
  };

  const handleSend = async (payload: ChatComposerSubmission) => {
    if (branchBusyRef.current) return;
    await submitUserMessage(payload, sessionRef.current);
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

  const handleCopyMessage = async (message: ChatMessageType) => {
    const text = getMessageText(message);
    if (!text) {
      showToast('warning', '当前对话没有可复制内容');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('info', '已复制对话内容');
    } catch (err) {
      console.error('[ChatDialog] copy message failed:', err);
      showToast('error', '复制对话失败');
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
    if (isStreaming || branchBusyRef.current) return;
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

  const handleSelectBranch = async (branchId: string) => changeBranch(async () => {
    if (!rootPath || branchId === session.leafId) return;
    const next = await window.electronAPI.chatSelectBranch(rootPath, session.id, branchId);
    if (rootPathRef.current !== rootPath) return;
    clearComposerDraft();
    setSession(normalizeLoadedSession(next));
    shouldAutoScrollRef.current = true;
  });

  const handleLoadSession = async (sessionId: string) => {
    if (!rootPath || !sessionId || (branchBusyRef.current && !sessionLoadRef.current)) return;
    if (isStreaming) {
      showToast('warning', '请先停止当前生成，再切换会话');
      return;
    }
    const request = {};
    sessionLoadRef.current = request;
    branchBusyRef.current = true;
    setBranchBusy(true);
    try {
      if (sessionId === sessionRef.current.id) return;
      const loaded = await window.electronAPI.chatLoadSession(rootPath, sessionId);
      if (!loaded || sessionLoadRef.current !== request || rootPathRef.current !== rootPath) return;
      clearComposerDraft();
      shouldAutoScrollRef.current = true;
      setSession(normalizeLoadedSession(loaded));
    } catch (error) {
      if (sessionLoadRef.current === request) showError('加载会话失败', error);
    } finally {
      if (sessionLoadRef.current === request) {
        sessionLoadRef.current = null;
        branchBusyRef.current = false;
        setBranchBusy(false);
      }
    }
  };

  const resetSession = () => {
    clearComposerDraft();
    shouldAutoScrollRef.current = true;
    setSession(createEmptySession());
  };

  const handleNewSession = async () => {
    if (branchBusyRef.current && !sessionLoadRef.current) return;
    if (isStreaming) {
      showToast('warning', '请先停止当前生成，再新建会话');
      return;
    }
    if (sessionLoadRef.current) {
      sessionLoadRef.current = null;
      branchBusyRef.current = false;
      setBranchBusy(false);
    }
    resetSession();
  };

  const handleDeleteSession = async () => {
    if (branchBusyRef.current || isStreaming) return;
    if (!rootPath || !session.id) return;
    await window.electronAPI.chatDeleteSession(rootPath, session.id);
    window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT));
    resetSession();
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

  useEffect(() => {
    if (!sessionCommand) return;
    if (sessionCommand.kind === 'select') {
      if (sessionCommand.sessionId) void handleLoadSession(sessionCommand.sessionId);
    } else if (sessionCommand.kind === 'new') {
      void handleNewSession();
    } else if (sessionCommand.kind === 'deleted') {
      if (sessionCommand.sessionId !== sessionRef.current.id) return;
      resetSession();
    } else if (sessionCommand.sessionId === sessionRef.current.id) {
      setSession(current => ({ ...current, title: sessionCommand.title }));
    }
  }, [sessionCommand]);

  useEffect(() => {
    onActiveSessionChange(session.id);
  }, [session.id, onActiveSessionChange]);

  const toolOccurrences = new Map<string, number>();
  const runStatusText = session.runStatus === 'running'
    ? { reading: '阅读资料', modifying: '修改资源', waiting_author: '等待作者', finalizing: '收尾中', stopping: '停止收尾中' }[session.runPhase ?? 'reading']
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
                ? <div className="chat-session-control"><CompanionSessions rootPath={rootPath} session={session} disabled={isStreaming || branchBusy} onSelect={id => void handleLoadSession(id)} /></div>
                : <h2 className="truncate text-sm font-semibold">{session.title}</h2>}
              {!isSidebar && <IconButton label="修改当前会话标题" type="button" className="chat-header-action chat-rename-title" disabled={!session.id} onClick={() => setRenameTitleOpen(true)}><Pencil size={13} /></IconButton>}
            </div>
            {runStatusText && <div className="chat-run-status mt-0.5 text-xs aw-text-muted" role="status">任务：{runStatusText}</div>}
          </div>
        </div>
        <div className="chat-header-actions">
          {isSidebar
            ? <IconButton label="新建会话" type="button" disabled={!rootPath || isStreaming || branchBusy} onClick={() => void handleNewSession()} className="chat-header-action"><Plus size={16} aria-hidden="true" /></IconButton>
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
                  onCopyMessage={handleCopyMessage}
                  onRetryMessage={handleRetryMessage}
                  onEditMessage={handleEditMessage}
                  versions={message.role === 'user' ? message.versions : undefined}
                  versionsDisabled={isStreaming || branchBusy}
                  onSelectVersion={handleSelectBranch}
                  loadReadPage={rootPath && session.id && message.role === 'tool' && (message.toolName === 'read' || message.toolName === 'subagent')
                    ? (index, offset, childCallId) => window.electronAPI.chatReadToolText(rootPath, session.id, message.toolCallId, index, offset, childCallId)
                    : undefined}
                />
                {message.role === 'error' && isChatGPTUsageLimit(message.message) && <ChatGPTUsageLink rootPath={rootPath} />}
                {reviewAnchors.has(message.id) && (
                  <div className="mt-3" data-turn-review>
                    <TurnChanges turns={turns} onCompare={onCompare} rootPath={rootPath!} requestId={reviewAnchors.get(message.id)!} themeId={appSettings.themeId} />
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
        projectRef={rootPath}
        selectedTextContext={selectedTextContext}
        annotationBatch={annotationBatch} onAnnotationBatchChange={onAnnotationBatchChange}
        previousImages={previousImages}
        nextImageNumber={session.nextImageNumber ?? 1}
        disabled={isSubmitting || branchBusy || !rootPath}
        isStreaming={isStreaming}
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
