import { Button } from '../../components/ui/controls'
import React, { useEffect, useId, useRef, useState } from 'react';
import { Brain, ChevronDown, ChevronLeft, ChevronRight, Copy, Pencil, RotateCcw } from 'lucide-react';
import type { ChatImageAttachment, ChatMessage as ChatMessageType } from '../../global';
import { chatImageLabel } from '../../../../shared/chat-image-references';
import { MarkdownContent } from '../../components/MarkdownContent';
import { ToolMessage } from './ToolMessage';
import { attachedChatImages } from './chat-state';
import { ChatImagePreview } from './ChatImagePreview';

interface ChatMessageProps {
  message: ChatMessageType;
  onCopyMessage: (message: ChatMessageType) => void;
  onRetryMessage: (messageId: string) => void;
  onEditMessage: (messageId: string) => void;
  versions?: Extract<ChatMessageType, { role: 'user' }>['versions'];
  versionsDisabled?: boolean;
  onSelectVersion?: (branchId: string) => void;
}


function formatMessageTime(timestamp: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp);
}

const ThinkingMessage: React.FC<{ message: Extract<ChatMessageType, { role: 'thinking' }> }> = ({ message }) => {
  const [open, setOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open && previewRef.current) previewRef.current.scrollTop = previewRef.current.scrollHeight;
  }, [message.content, open]);

  return (
    <div className="chat-thinking-card px-3 py-2 text-xs aw-text-muted">
      <Button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 py-1 text-left font-medium"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
      >
        <Brain size={13} className="text-accent" />
        <span>思考过程{message.isStreaming ? '…' : ''}</span>
        {message.isStreaming && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />}
        <ChevronRight size={12} className={`ml-auto transition-transform ${open ? 'rotate-90' : ''}`} />
      </Button>
      <div
        ref={previewRef}
        className={`${open ? 'max-h-96 overflow-auto' : 'chat-thinking-preview h-16 overflow-hidden'} mt-1 border-t whitespace-pre-wrap pt-2 leading-5`}
        style={{ borderColor: 'var(--aw-border-soft)' }}
      >
        {message.content || (message.isStreaming ? '正在思考…' : '')}{message.isStreaming ? '|' : ''}
      </div>
    </div>
  );
};

const UserMessageContent: React.FC<{ content: string; children?: React.ReactNode }> = ({ content, children }) => {
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const contentId = useId();

  useEffect(() => {
    const element = contentRef.current;
    if (!element || expanded) return;

    const updateOverflow = () => setCanExpand(element.scrollHeight > element.clientHeight + 1);
    updateOverflow();
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(element);
    return () => observer.disconnect();
  }, [content, expanded]);

  return (
    <div className="chat-user-message max-w-full px-4 py-3 text-sm leading-6">
      <div
        ref={contentRef}
        id={contentId}
        className={`chat-user-message-content whitespace-pre-wrap break-words ${expanded ? 'is-expanded max-h-96 overflow-auto' : 'chat-user-message-collapsed max-h-36 overflow-hidden'}`}
        data-truncated={!expanded && canExpand ? 'true' : undefined}
      >
        {children ?? content}
      </div>
      {canExpand && (
        <div className="chat-user-message-footer">
          <Button
            type="button"
            className="chat-user-message-toggle"
            onClick={() => {
              if (expanded && contentRef.current) contentRef.current.scrollTop = 0;
              setExpanded(value => !value);
            }}
            aria-expanded={expanded}
            aria-controls={contentId}
          >
            <span>{expanded ? '收起' : '展开全文'}</span>
            <ChevronDown size={14} aria-hidden="true" className={expanded ? 'is-expanded' : ''} />
          </Button>
        </div>
      )}
    </div>
  );
};

const MessageActions: React.FC<{
  message: ChatMessageType;
  canRetry?: boolean;
  canEdit?: boolean;
  onCopyMessage: (message: ChatMessageType) => void;
  onRetryMessage: (messageId: string) => void;
  onEditMessage: (messageId: string) => void;
}> = ({ message, canRetry, canEdit, onCopyMessage, onRetryMessage, onEditMessage }) => (
  <div className="chat-message-actions mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover/message:opacity-60 group-focus-within/message:opacity-60">
    <Button className="rounded-sm p-1 hover:bg-[var(--aw-hover-bg)] focus-visible:opacity-100" onClick={() => onCopyMessage(message)} aria-label="复制对话">
      <Copy size={13} />
    </Button>
    {canRetry && (
      <Button className="rounded-sm p-1 hover:bg-[var(--aw-hover-bg)] focus-visible:opacity-100" onClick={() => onRetryMessage(message.id)} aria-label="重新生成">
        <RotateCcw size={13} />
      </Button>
    )}
    {canEdit && (
      <Button className="rounded-sm p-1 hover:bg-[var(--aw-hover-bg)] focus-visible:opacity-100" onClick={() => onEditMessage(message.id)} aria-label="修改对话内容">
        <Pencil size={13} />
      </Button>
    )}
  </div>
);

const MessageVersions: React.FC<Pick<ChatMessageProps, 'versions' | 'versionsDisabled' | 'onSelectVersion'>> = ({ versions, versionsDisabled, onSelectVersion }) => {
  if (!versions || versions.branchIds.length < 2) return null;
  return (
    <div className="chat-message-versions flex items-center gap-1 text-xs aw-text-muted" role="group" aria-label="消息版本">
      <Button type="button" className="rounded-sm p-1 hover:bg-[var(--aw-hover-bg)]" aria-label="上一个版本" disabled={versionsDisabled || versions.current <= 1} onClick={() => onSelectVersion?.(versions.branchIds[versions.current - 2])}><ChevronLeft size={14} /></Button>
      <span className="min-w-9 text-center tabular-nums" aria-live="polite">{versions.current} / {versions.branchIds.length}</span>
      <Button type="button" className="rounded-sm p-1 hover:bg-[var(--aw-hover-bg)]" aria-label="下一个版本" disabled={versionsDisabled || versions.current >= versions.branchIds.length} onClick={() => onSelectVersion?.(versions.branchIds[versions.current])}><ChevronRight size={14} /></Button>
    </div>
  );
};

export const ChatMessage: React.FC<ChatMessageProps> = ({ message, onCopyMessage, onRetryMessage, onEditMessage, versions, versionsDisabled, onSelectVersion }) => {
  const [preview, setPreview] = useState<ChatImageAttachment>();
  if (message.role === 'user') {
    const attached = attachedChatImages(message);
    return (
      <div className="group/message flex min-w-0 justify-end">
        <div className="flex min-w-0 max-w-[92%] flex-col items-end sm:max-w-[82%]">
          {!!attached.length && (
            <div className="mb-2 flex max-w-full flex-wrap justify-end gap-2">
              {attached.map(image => (
                <Button key={image.assetId} type="button" className="chat-image-thumbnail relative h-28 min-w-16 max-w-full overflow-hidden rounded-lg border border-[var(--aw-border-soft)]" aria-label={`查看${image.name}`} onClick={() => setPreview(image)}>
                  {image.dataUrl && <img src={image.dataUrl} alt={image.originalName} className="h-full w-auto max-w-56 object-contain" />}
                  <span className="absolute inset-x-0 bottom-0 truncate bg-panel px-1.5 py-1 text-center text-xs text-on-accent">{image.name}</span>
                </Button>
              ))}
            </div>
          )}
          {message.content && <UserMessageContent content={message.content}>
            {message.bodyParts?.map((part, index) => {
              if (part.type === 'text') return part.text;
              const image = message.images?.find(candidate => candidate.assetId === part.assetId);
              return image ? <Button key={index} type="button" className="mention-node" onClick={() => setPreview(image)}>{chatImageLabel(image.name)}</Button> : '〔图片〕';
            })}
          </UserMessageContent>}
          <ChatImagePreview image={preview} onClose={() => setPreview(undefined)} />
          <div className="mt-1 px-1 text-xs aw-text-muted">你 · {formatMessageTime(message.timestamp)}</div>
          <div className="flex items-center gap-2">
            <MessageActions
              message={message}
              canRetry
              canEdit
              onCopyMessage={onCopyMessage}
              onRetryMessage={onRetryMessage}
              onEditMessage={onEditMessage}
            />
            <MessageVersions versions={versions} versionsDisabled={versionsDisabled} onSelectVersion={onSelectVersion} />
          </div>
        </div>
      </div>
    );
  }

  if (message.role === 'assistant') {
    return (
      <div className="group/message min-w-0">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-xs font-semibold aw-text-muted">Qings</span>
            <span className="text-xs aw-text-muted">{formatMessageTime(message.timestamp)}</span>
            {message.isStreaming && <span className="flex items-center gap-1 text-xs text-accent"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />生成中</span>}
          </div>
          <div className="chat-assistant-response rounded-2xl px-4 py-3.5 sm:px-5">
            <MarkdownContent content={message.content} isStreaming={message.isStreaming} />
          </div>
          <MessageActions message={message} canRetry={!message.isStreaming} onCopyMessage={onCopyMessage} onRetryMessage={onRetryMessage} onEditMessage={onEditMessage} />
        </div>
      </div>
    );
  }

  if (message.role === 'thinking') {
    return (
      <div className="group/message">
        <ThinkingMessage message={message} />
        <MessageActions message={message} onCopyMessage={onCopyMessage} onRetryMessage={onRetryMessage} onEditMessage={onEditMessage} />
      </div>
    );
  }

  if (message.role === 'tool') {
    return <div><ToolMessage message={message} /></div>;
  }

  return null;
};
