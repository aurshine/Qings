import { Button } from '../../components/ui/controls'
import React, { useEffect, useId, useRef, useState } from 'react';
import { Brain, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Feather, FileText, GitBranch, Loader2, Pencil, RotateCcw } from 'lucide-react';
import type { ChatImageAttachment, ChatMessage as ChatMessageType } from '../../global';
import { chatImageLabel } from '../../../../shared/chat-image-references';
import { parser } from '@lezer/markdown';
import { ProjectLink, projectLink } from '../../components/ProjectLink';
import { MarkdownContent } from '../../components/MarkdownContent';
import { ToolMessage } from './ToolMessage';
import { ModelRetryCard } from './ModelRetryCard';
import { showToast } from '../../utils/toastManager';
import { attachedChatImages, getMessageText } from './chat-state';
import { ChatImagePreview } from './ChatImagePreview';
import { resourceName, type ReadToolPageLoader } from './ToolResourceDetails';

interface ChatMessageProps {
  message: ChatMessageType;
  onRetryMessage: (messageId: string) => void;
  onEditMessage: (messageId: string) => void;
  onBranchSession?: (point: string) => void;
  creatingBranch?: string;
  actionsDisabled?: boolean;
  onSelectVersion?: (branchId: string, messageId: string) => void;
  loadReadPage?: ReadToolPageLoader;
}


function formatMessageTime(timestamp: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp);
}

// Keep the user's original formatting, including literal links in code samples.
function userLinks(text: string) {
  if (!text.includes('](')) return text;
  const nodes: React.ReactNode[] = [];
  let offset = 0;
  parser.parse(text).iterate({ enter(node) {
    if (node.name !== 'Link') return;
    const url = node.node.getChild('URL');
    const end = node.node.getChildren('LinkMark')[1];
    if (!url || !end) return;
    const href = text.slice(url.from, url.to).replace(/^<(.+)>$/, '$1');
    if (!projectLink(href)) return;
    nodes.push(text.slice(offset, node.from), <ProjectLink key={node.from} href={href}>{text.slice(node.from + 1, end.from)}</ProjectLink>);
    offset = node.to;
    return false;
  } });
  return [...nodes, text.slice(offset)];
}

function displayUserText(content: string) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decode = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, key: string) => entities[key]);
  const parts = content.split(/<SelectedText\s+path="([^"]*)"\s+offset="\d+"\s+limit="\d+">\r?\n([\s\S]*?)\r?\n<\/SelectedText>/);
  if (parts.length === 1) return userLinks(content);
  const rendered: React.ReactNode[] = [];
  for (let index = 0; index < parts.length; index += 3) {
    if (parts[index]) rendered.push(userLinks(parts[index]));
    if (parts[index + 1] === undefined) continue;
    const path = decode(parts[index + 1]);
    rendered.push(<details key={index} className="chat-quoted-selection">
      <summary><FileText size={13} aria-hidden="true" /><span>{resourceName(path)}</span><ChevronDown size={12} aria-hidden="true" /></summary>
      <div className="chat-quoted-selection-body"><div className="aw-text-muted">{path}</div><blockquote>{decode(parts[index + 2])}</blockquote></div>
    </details>);
  }
  return rendered;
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
    <div className="chat-user-message max-w-full text-sm leading-6">
      <div
        ref={contentRef}
        id={contentId}
        className={`chat-user-message-content whitespace-pre-wrap break-words ${expanded ? 'is-expanded max-h-96 overflow-auto' : 'chat-user-message-collapsed max-h-36 overflow-hidden'}`}
        data-truncated={!expanded && canExpand ? 'true' : undefined}
      >
        {children ?? displayUserText(content)}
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

function CopyMessageButton({ message }: Pick<ChatMessageProps, 'message'>) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const copy = async () => {
    const text = getMessageText(message);
    if (!text) return showToast('warning', '当前对话没有可复制内容');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      showToast('error', '复制对话失败');
    }
  };

  return (
    <Button className="chat-copy-message" onClick={copy} aria-label={copied ? '已复制' : '复制对话'} data-copied={copied || undefined}>
      {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
    </Button>
  );
}

function MessageActions({ message, onRetryMessage, onEditMessage, onBranchSession, creatingBranch, actionsDisabled, onSelectVersion }: ChatMessageProps) {
  const versions = message.role === 'user' ? message.versions : undefined;
  const point = message.role === 'assistant' ? message.branchPointId : undefined;
  const creating = !!point && point === creatingBranch;
  const canRetry = message.role === 'user' || (message.role === 'assistant' && !message.isStreaming);
  return (
    <div className="chat-message-actions" role="group" aria-label="消息操作">
      <CopyMessageButton message={message} />
      {message.role === 'user' && (
        <Button onClick={() => onEditMessage(message.id)} disabled={actionsDisabled} aria-label="修改对话内容">
          <Pencil size={16} aria-hidden />
        </Button>
      )}
      {canRetry && (
        <Button onClick={() => onRetryMessage(message.id)} disabled={actionsDisabled} aria-label="重新生成">
          <RotateCcw size={16} aria-hidden />
        </Button>
      )}
      {point && onBranchSession && (
        <Button className="chat-branch-action" onClick={() => onBranchSession(point)} disabled={!!creatingBranch}
          aria-label="从此处新建分支会话" aria-busy={creating}>
          {creating ? <Loader2 className="animate-spin" size={16} aria-hidden /> : <GitBranch size={17} aria-hidden />}
        </Button>
      )}
      {versions && versions.branchIds.length > 1 && (
        <div className="chat-message-versions" role="group" aria-label="消息版本">
          <Button aria-label="上一个版本" disabled={actionsDisabled || versions.current <= 1}
            onClick={() => onSelectVersion?.(versions.branchIds[versions.current - 2], message.id)}><ChevronLeft size={16} aria-hidden /></Button>
          <span aria-live="polite">{versions.current} / {versions.branchIds.length}</span>
          <Button aria-label="下一个版本" disabled={actionsDisabled || versions.current >= versions.branchIds.length}
            onClick={() => onSelectVersion?.(versions.branchIds[versions.current], message.id)}><ChevronRight size={16} aria-hidden /></Button>
        </div>
      )}
    </div>
  );
}

export const ChatMessage: React.FC<ChatMessageProps> = props => {
  const { message, loadReadPage } = props;
  const [preview, setPreview] = useState<ChatImageAttachment>();
  if (message.role === 'user') {
    const attached = attachedChatImages(message);
    return (
      <div className="chat-author">
        <div className="chat-author-content">
          <div className="chat-author-note">
            <div className="chat-message-byline">
              <strong>{message.steeringId ? '你 · 追加' : '你'}</strong>
              <time dateTime={new Date(message.timestamp).toISOString()}>{formatMessageTime(message.timestamp)}</time>
            </div>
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
                if (part.type === 'text') return <React.Fragment key={index}>{displayUserText(part.text)}</React.Fragment>;
                const image = message.images?.find(candidate => candidate.assetId === part.assetId);
                return image ? <Button key={index} type="button" className="mention-node" onClick={() => setPreview(image)}>{chatImageLabel(image.name)}</Button> : '〔图片〕';
              })}
            </UserMessageContent>}
          </div>
          <ChatImagePreview image={preview} onClose={() => setPreview(undefined)} />
          <MessageActions {...props} />
        </div>
      </div>
    );
  }

  if (message.role === 'assistant') {
    return (
      <div className="chat-assistant min-w-0">
        <div className="chat-message-byline">
          <span className="chat-assistant-mark"><Feather size={14} aria-hidden="true" /></span>
          <strong>Qings</strong>
          <time dateTime={new Date(message.timestamp).toISOString()}>{formatMessageTime(message.timestamp)}</time>
          {message.isStreaming && <span className="flex items-center gap-1 text-xs text-accent"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />生成中</span>}
        </div>
        <div className="chat-assistant-response">
          <MarkdownContent content={message.content} isStreaming={message.isStreaming} />
        </div>
        <MessageActions {...props} />
      </div>
    );
  }

  if (message.role === 'thinking') {
    return (
      <div>
        <ThinkingMessage message={message} />
        <MessageActions {...props} />
      </div>
    );
  }

  if (message.role === 'tool') {
    return <ToolMessage message={message} loadReadPage={loadReadPage} />;
  }

  if (message.role === 'model_retry') return <ModelRetryCard message={message} />;

  return null;
};
