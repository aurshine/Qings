import { prepareChatTurnContext } from './chat-turn-context';
import { useChatPosition } from './useChatPosition';
import { ReasoningSelect } from './ReasoningSelect';
import { getModelReasoningSetting, withModelReasoningSetting } from '../../../../shared/ai-settings';
import { Button, IconButton } from '../../components/ui/controls'
import './chat-workspace.css'
import { buildChatRequest } from './chat-request';
import { useChatSession } from './useChatSession';
import { useChatStream } from './useChatStream';
import { useChatModel, modelSelectionKey } from './useChatModel';
import { genId, createEmptySession, normalizeChatImages, countUploadedImages, normalizeLoadedSession, getMessageText, prepareUserTurn, turnReviewAnchors, type ChatSessionCommand } from './chat-state'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Bot, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import type { ChatImageAttachment, ChatMessage as ChatMessageType, ChatSession, SelectedTextContext } from '../../global';
import type { AppSettingsState } from '../../global';
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants';
import { ChatMessage } from './ChatMessage';
import { TurnChanges } from './TurnChanges';
import { MentionInput } from './MentionInput';
import { parseMentions } from './mentionResolver';
import { showToast } from '../../utils/toastManager';
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants';
import { ModelSelect } from '../../components/ModelSelect';
import { ChatGPTUsageLink } from '../../components/ChatGPTUsageLink';
import { ChatTurnNavigator, type ChatTurnSummary } from './ChatTurnNavigator';
import PromptDialog from '../../components/PromptDialog';
import { ChatUsage } from './ChatUsage';

export interface ChatDialogProps {
  rootPath: string | null;
  appSettings: AppSettingsState;
  onSettingsPatch?: (patch: Partial<AppSettingsState>) => void;
  selectedTextContext: SelectedTextContext | null;
  activeFilePath?: string;
  variant?: 'full' | 'sidebar';
  sessionCommand?: ChatSessionCommand;
  onActiveSessionChange: (sessionId: string) => void;
}

export const ChatDialog: React.FC<ChatDialogProps> = ({
  rootPath,
  appSettings,
  onSettingsPatch,
  selectedTextContext,
  activeFilePath,
  variant = 'full',
  sessionCommand,
  onActiveSessionChange,
}) => {
  const isSidebar = variant === 'sidebar';
  const sessionState = useChatSession(rootPath);
  const { session, sessionRef, setSession, startSession } = sessionState;
  const { isStreaming, sessionTokenUsage, beginRequest, finishRequest, isCurrentRequest, adoptRequestId, stopRequest } = useChatStream(rootPath, sessionState);
  const { modelOptions, activeModelSelection, activeModelKey, modelsLoading, handleModelChange } = useChatModel(appSettings, rootPath);
  const [draftText, setDraftText] = useState('');
  const [draftImages, setDraftImages] = useState<ChatImageAttachment[]>([]);
  const [draftResetKey, setDraftResetKey] = useState(0);
  const [renameTitleOpen, setRenameTitleOpen] = useState(false);
  const [branchBusy, setBranchBusy] = useState(false);
  const branchBusyRef = useRef(false);
  const editingUserRef = useRef<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;
  const clearComposerDraft = useCallback(() => {
    editingUserRef.current = null;
    setEditingUserId(null);
    setDraftText('');
    setDraftImages([]);
    setDraftResetKey(key => key + 1);
  }, []);
  const userTurns = useMemo<ChatTurnSummary[]>(() => session.messages
    .filter(message => message.role === 'user')
    .map(message => ({ id: message.id, content: message.content, imageCount: message.images?.length ?? 0 })), [session.messages]);
  const { activeTurnId, showScrollToBottom, listRef, shouldAutoScrollRef, messageElementsRef, handleMessageListScroll, handleMessageListWheel, handleJumpToTurn, handleScrollToBottom } = useChatPosition(session, userTurns);
  const reviewAnchors = useMemo(() => turnReviewAnchors(session.messages), [session.messages]);
  const referenceMessages = useMemo(() => {
    const index = editingUserId ? session.messages.findIndex(message => message.id === editingUserId) : -1;
    return index >= 0 ? session.messages.slice(0, index) : session.messages;
  }, [session.messages, editingUserId]);
  const nextImageNumber = useMemo(() => countUploadedImages(referenceMessages) + 1, [referenceMessages]);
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
    { text, mentions, images }: { text: string; mentions: string[]; images: ChatImageAttachment[] },
    baseSession: ChatSession,
    resolvedContextOverride?: string,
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
    const editingIndex = editingUserRef.current ? baseSession.messages.findIndex(message => message.id === editingUserRef.current) : -1;
    const referenceMessages = editingIndex >= 0 ? baseSession.messages.slice(0, editingIndex) : baseSession.messages;
    try {
      ({ mentionContext, submittedImages } = await prepareChatTurnContext(mentions, images, referenceMessages, selectedTextContext, resolvedContextOverride));
    } catch (err) {
      if (!finishRequest(requestId)) return;
      showToast('error', err instanceof Error ? err.message : '解析引用上下文失败');
      return;
    }
    if (!isCurrentRequest(requestId)) return;
    if (editingUserRef.current) {
      try {
        baseSession = await window.electronAPI.chatForkBranch(rootPath, baseSession.id, editingUserRef.current);
      } catch (error) {
        finishRequest(requestId);
        showToast('error', error instanceof Error ? error.message : '创建版本失败');
        return;
      }
      if (!isCurrentRequest(requestId)) return;
    }
    const { session: nextSession, isFirstMessage } = prepareUserTurn({
      session: baseSession, text, images: submittedImages, context: mentionContext,
    });
    nextSession.runStatus = 'running';
    nextSession.runPhase = 'reading';
    const requestMessage = nextSession.messages.at(-1);
    if (requestMessage?.role === 'user') requestMessage.requestId = requestId;
    clearComposerDraft();
    shouldAutoScrollRef.current = true;
    setSession(nextSession);
    try {
      const submittedMessage = nextSession.messages.at(-1);
      if (rootPath && submittedMessage?.role === 'user' && submittedMessage.images?.length) {
        const savedAssets = await window.electronAPI.chatSaveAssets(rootPath, nextSession.id, submittedMessage.images);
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
        activeFilePath,
      }));

      if (!isCurrentRequest(requestId)) {
        if (result.stream) await window.electronAPI.aiChatAbort(result.requestId);
        return;
      }
      if (!result.stream) {
        if (!finishRequest(requestId)) return;
        const message = result.error?.message || 'AI 请求失败';
        setSession(prev => ({ ...prev, runStatus: 'failed', runPhase: undefined, messages: [...prev.messages, { id: genId(), role: 'error', message, timestamp: Date.now() }] }));
      } else if (result.requestId !== requestId) {
        adoptRequestId(requestId, result.requestId);
      }
    } catch (err) {
      if (!finishRequest(requestId)) return;
      const message = err instanceof Error ? err.message : 'AI 请求失败';
      setSession(prev => ({ ...prev, runStatus: 'failed', runPhase: undefined, messages: [...prev.messages, { id: genId(), role: 'error', message, timestamp: Date.now() }] }));
    }
  };

  const handleSend = async (payload: { text: string; mentions: string[]; images: ChatImageAttachment[] }) => {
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
    catch (error) { showToast('error', error instanceof Error ? error.message : '切换分支失败'); }
    finally { branchBusyRef.current = false; setBranchBusy(false); }
  };

  const handleRetryMessage = async (messageId: string) => changeBranch(async () => {
    const userMessage = session.messages[findRetryUserIndex(messageId)];
    if (!rootPath || !userMessage || userMessage.role !== 'user') return;
    const baseSession = await window.electronAPI.chatForkBranch(rootPath, session.id, userMessage.id);
    if (rootPathRef.current !== rootPath) return;
    setSession(baseSession);
    clearComposerDraft();
    await submitUserMessage(
      { text: userMessage.content, mentions: parseMentions(userMessage.content), images: normalizeChatImages(userMessage.images) },
      baseSession,
      userMessage.resolvedContext ?? '',
    );
  });

  const handleEditMessage = async (messageId: string) => changeBranch(async () => {
    const userMessage = session.messages.find(message => message.id === messageId && message.role === 'user');
    if (!rootPath || !userMessage || userMessage.role !== 'user') return;
    editingUserRef.current = userMessage.id;
    setEditingUserId(userMessage.id);
    setDraftText(userMessage.content);
    setDraftImages(normalizeChatImages(userMessage.images));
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
    if (!rootPath || !sessionId || branchBusyRef.current) return;
    if (isStreaming) {
      showToast('warning', '请先停止当前生成，再切换会话');
      return;
    }
    const loaded = await window.electronAPI.chatLoadSession(rootPath, sessionId);
    if (loaded) {
      clearComposerDraft();
      shouldAutoScrollRef.current = true;
      setSession(normalizeLoadedSession(loaded));
    }
  };

  const resetSession = () => {
    clearComposerDraft();
    shouldAutoScrollRef.current = true;
    setSession(createEmptySession());
  };

  const handleNewSession = async () => {
    if (branchBusyRef.current) return;
    if (isStreaming) {
      showToast('warning', '请先停止当前生成，再新建会话');
      return;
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
      showToast('error', error instanceof Error ? error.message : '修改会话标题失败');
    }
  };

  useEffect(() => {
    if (!sessionCommand) return;
    if (sessionCommand.kind === 'select') {
      if (sessionCommand.sessionId && sessionCommand.sessionId !== sessionRef.current.id) void handleLoadSession(sessionCommand.sessionId);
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

  return (
    <div className="chat-workspace flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden text-sm">
      <div className="chat-header flex w-full min-w-0 items-center justify-between gap-4 border-b px-6 py-2">
        <div className="chat-header-identity flex min-w-0 flex-1 items-center gap-3">
          {isSidebar ? <IconButton label="新建会话" type="button" disabled={!rootPath || isStreaming || branchBusy} onClick={() => void handleNewSession()} className="chat-header-action"><MessageSquare size={16} aria-hidden="true" /></IconButton> : <MessageSquare size={16} className="aw-text-muted" aria-hidden="true" />}
          <div className={`min-w-0 ${isSidebar ? 'flex-1' : ''}`}>
            <div className="flex min-w-0 items-center gap-1">
              <div className={`truncate text-sm font-semibold ${isSidebar ? 'flex-1' : ''}`}>{session.title}</div>
              {!isSidebar && <IconButton label="修改当前会话标题" type="button" className="chat-header-action chat-rename-title" disabled={!session.id} onClick={() => setRenameTitleOpen(true)} aria-label="修改当前会话标题"><Pencil size={13} /></IconButton>}
            </div>
            {!isSidebar && <div className="mt-0.5 flex items-center gap-1 truncate text-xs aw-text-muted"><Bot size={12} />Qings<span>·</span><span className="truncate">{activeFilePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || '未选择文稿'}</span></div>}
            {session.runStatus && session.runStatus !== 'idle' && <div className="mt-0.5 text-xs aw-text-muted" role="status" aria-live="polite">任务：{session.runStatus === 'running' ? ({ reading: '阅读资料', modifying: '修改资源', waiting_author: '等待作者', finalizing: '收尾中', stopping: '停止收尾中' }[session.runPhase ?? 'reading']) : ({ completed: '已完成', incomplete: '部分完成 · Skill 未完成', failed: '失败', stopped: '已停止', interrupted: '上次运行中断' }[session.runStatus])}</div>}
          </div>
        </div>
        <div className="chat-header-actions flex min-w-0 items-center gap-2">
          <div className="chat-model-control">
            <ModelSelect
              value={activeModelKey}
              onChange={handleModelChange}
              disabled={isStreaming || modelOptions.length === 0}
              compact
              placeholder={modelsLoading ? '正在检查模型配置…' : '没有已配置的模型'}
              options={modelOptions.map(option => ({ value: modelSelectionKey(option), label: option.label, provider: option.providerName, description: option.model }))}
            />
          </div>
          {activeModelSelection && onSettingsPatch && <div className="chat-reasoning-control"><ReasoningSelect
            compact disabled={isStreaming}
            value={getModelReasoningSetting(appSettings, activeModelSelection.provider, activeModelSelection.model, activeModelSelection.thinkingLevels)}
            options={['auto', ...activeModelSelection.thinkingLevels]}
            onChange={setting => onSettingsPatch({ modelThinkingLevels: withModelReasoningSetting(appSettings, activeModelSelection.provider, activeModelSelection.model, setting) })}
          /></div>}
          <ChatUsage usage={sessionTokenUsage} contextTokens={session.contextTokens} contextBreakdown={session.contextBreakdown} contextWindow={activeModelSelection?.contextWindow} scope={`${rootPath}:${session.id}:${activeModelKey}`} />
          {!isSidebar && <IconButton label="删除当前会话" className="chat-header-action chat-delete-session" disabled={!session.id || branchBusy || isStreaming} onClick={handleDeleteSession}><Trash2 size={15} /></IconButton>}
        </div>
      </div>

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
          <div className="mx-auto min-w-0 w-full max-w-4xl space-y-6">
          {session.messages.length === 0 ? (
            <div className="chat-empty"><MessageSquare size={28} aria-hidden="true" /><h2>一起推进你的故事</h2><p>讨论情节、打磨文字，或用 @ 引用文稿与草图。<br />从一个想法开始。</p></div>
          ) : session.messages.map((message) => (
              <div
                key={message.id}
                id={`chat-message-${message.id}`}
                ref={element => {
                  if (element) messageElementsRef.current.set(message.id, element);
                  else messageElementsRef.current.delete(message.id);
                }}
                className="scroll-mt-6"
              >
                <ChatMessage
                  message={message}
                  onCopyMessage={handleCopyMessage}
                  onRetryMessage={handleRetryMessage}
                  onEditMessage={handleEditMessage}
                  versions={message.role === 'user' ? message.versions : undefined}
                  versionsDisabled={isStreaming || branchBusy}
                  onSelectVersion={handleSelectBranch}
                />
                {message.role === 'error' && /subscription_sharing_usage_limit_exceeded/.test(message.message) && <ChatGPTUsageLink rootPath={rootPath} />}
                {reviewAnchors.has(message.id) && (
                  <div className="mt-3" data-turn-review>
                    <TurnChanges rootPath={rootPath!} requestId={reviewAnchors.get(message.id)!} themeId={appSettings.themeId} />
                  </div>
                )}
              </div>
            ))}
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
        previousImages={previousImages}
        disabled={isStreaming || branchBusy || !rootPath}
        isStreaming={isStreaming}
        draftText={draftText}
        draftResetKey={draftResetKey}
        draftImages={draftImages}
        imageNameStart={nextImageNumber}
        onSend={handleSend}
        onAbort={handleAbort}
      />
    </div>
  );
};
