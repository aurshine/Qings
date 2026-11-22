export { applyChunk, cloneMessagesForUpdate } from '../../../../shared/chat-projection'
import type { ChatTurnInput, ChatImageAttachment, ChatMessage as ChatMessageType, ChatSession, TokenUsage } from '../../global'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import { addTokenUsage, emptyUsage, displayTokenTotals } from '../../../../shared/token-usage'
import type { AiChatStreamEndData } from '../../../../shared/ai-contracts'

// Anchor review to the last visible message of each user turn, including failed/stopped turns.
export function turnReviewAnchors(messages: ChatMessageType[]): Map<string, string> {
  const anchors = new Map<string, string>()
  let requestId: string | undefined
  let lastMessageId: string | undefined
  for (const message of messages) {
    if (message.role === 'user') {
      if (requestId && lastMessageId) anchors.set(lastMessageId, requestId)
      requestId = message.requestId
    }
    lastMessageId = message.id
  }
  if (requestId && lastMessageId) anchors.set(lastMessageId, requestId)
  return anchors
}

export function prepareUserTurn({ session, text, images, context }: {
  session: ChatSession
  text: string
  images: ChatImageAttachment[]
  context: string
}): { session: ChatSession; isFirstMessage: boolean } {
  const previousMessages = normalizeConversationImageNames(session.messages)
  const userMessage: ChatMessageType = {
    id: genId(), role: 'user', content: text, timestamp: Date.now(),
    resolvedContext: context || undefined,
    images: images.length ? normalizeChatImages(images, countUploadedImages(previousMessages) + 1) : undefined,
  }
  const expanded = expandSelectedText(userMessage.content, userMessage.resolvedContext ?? '')
  userMessage.content = expanded.content
  userMessage.resolvedContext = expanded.context || undefined
  const messages = [...previousMessages, userMessage]
  const now = new Date().toISOString()
  return {
    isFirstMessage: !session.id && !previousMessages.some(message => message.role === 'user'),
    session: {
      ...session,
      id: session.id || genId('session'),
      title: session.id ? session.title : fallbackTitleFromMessages(messages),
      createdAt: session.id ? session.createdAt : now,
      updatedAt: now,
      messages,
    },
  }
}

export function completeSessionTurn(session: ChatSession, result: AiChatStreamEndData): ChatSession {
  const alreadyCounted = session.usageTurns.some(turn => turn.requestId === result.requestId)
  const usage = !alreadyCounted && result.usage ? addTokenUsage(session.usage, result.usage) : session.usage
  return {
    ...session,
    runStatus: result.status ?? session.runStatus,
    runPhase: undefined,
    messages: finalizeInterruptedMessages(session.messages),
    usage,
    usageTurns: !alreadyCounted && result.usage
      ? [...session.usageTurns, { requestId: result.requestId, completedAt: Date.now(), usage: result.usage }]
      : session.usageTurns,
  }
}

export function genId(prefix = 'm') {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

export function createEmptySession(): ChatSession {
  const now = new Date().toISOString();
  return { leafId: null, id: '', title: '新会话', createdAt: now, updatedAt: now, messages: [], usage: createEmptyTokenUsage(), usageTurns: [] };
}

function createEmptyTokenUsage(): TokenUsage {
  return { usage: emptyUsage(), stages: [] };
}

export function formatTokenCount(count: number) {
  return new Intl.NumberFormat('zh-CN').format(count);
}

export function buildTokenUsageTitle(report: TokenUsage) {
  const usage = displayTokenTotals(report.usage);
  return `输入 ${formatTokenCount(usage.prompt_tokens)} / 输出 ${formatTokenCount(usage.completion_tokens)} / 总计 ${formatTokenCount(usage.total_tokens)}`;
}

export function fallbackTitleFromMessages(messages: ChatMessageType[]) {
  const first = messages.find(msg => msg.role === 'user');
  if (!first || first.role !== 'user') return '新会话';
  const title = first.content.replace(/\s+/g, ' ').trim()
    || (first.images?.length ? `图片对话（${first.images.length} 张）` : '新会话');
  return Array.from(title).slice(0, TITLE_MAX_LENGTH).join('');
}

function expandSelectedText(content: string, context: string) {
  const selection = context.match(/<SelectedText\s+path="[^"]*"\s+offset="\d+"\s+limit="\d+">[\s\S]*?<\/SelectedText>/)?.[0];
  const mention = /@(?:"selectedText"|selectedText(?![A-Za-z0-9_]))/g;
  if (selection && mention.test(content)) {
    // Replace only this submitted turn, without scanning history or the inserted body.
    content = content.replace(mention, () => selection);
    context = context.replace(selection, '').trim();
  }
  return { content, context };
}

function buildUserContentWithContext(message: ChatMessageType) {
  if (message.role !== 'user') return '';
  const content = message.content;
  const context = message.resolvedContext ?? '';
  return context ? `${content}\n\n## 引用上下文\n${context}` : content;
}

export function normalizeChatImages(images: ChatImageAttachment[] = [], startNumber = 1) {
  return images.map((image, index) => ({ ...image, name: `image-${startNumber + index}` }));
}

export function countUploadedImages(messages: ChatMessageType[]) {
  return messages.reduce((count, message) => (
    message.role === 'user' ? count + (message.images?.length ?? 0) : count
  ), 0);
}

function normalizeConversationImageNames(messages: ChatMessageType[]) {
  let nextNumber = 1;
  return messages.map(message => {
    if (message.role !== 'user' || !message.images?.length) return message;
    const images = normalizeChatImages(message.images, nextNumber);
    nextNumber += images.length;
    return { ...message, images };
  });
}

function normalizeSessionImageNames(session: ChatSession): ChatSession {
  return { ...session, messages: normalizeConversationImageNames(session.messages) };
}

const INTERRUPTED_RUN_MESSAGE = '上次运行已中断，未收到完成事件';

export function finalizeInterruptedMessages(messages: ChatMessageType[]): ChatMessageType[] {
  return messages.map(message => {
    if (message.role === 'tool' && message.status === 'running') {
      return { ...message, status: 'error' as const, error: message.error || INTERRUPTED_RUN_MESSAGE };
    }
    if (message.role === 'assistant' || message.role === 'thinking') {
      return message.isStreaming ? { ...message, isStreaming: false } : message;
    }
    return message;
  });
}

export function normalizeLoadedSession(session: ChatSession): ChatSession {
  const normalized = normalizeSessionImageNames(session);
  return { ...normalized, runStatus: normalized.runStatus === 'running' ? 'interrupted' : normalized.runStatus, runPhase: undefined, messages: finalizeInterruptedMessages(normalized.messages) };
}

export function buildUserAiContent(message: ChatMessageType): ChatTurnInput['content'] {
  if (message.role !== 'user') return '';
  const text = buildUserContentWithContext(message);
  const images = message.images ?? [];
  if (images.length === 0) return text;

  const content: Exclude<ChatTurnInput['content'], string> = [{
    type: 'text',
    text: text
      ? `${text}\n\n## 上传图片\n以下图片按上传顺序命名，请使用对应标签指代图片。`
      : '## 上传图片\n以下图片按上传顺序命名，请查看图片并使用对应标签指代图片。',
  }];
  for (const image of images) {
    content.push(
      { type: 'text', text: `<${image.name}>` },
      { type: 'image_asset', assetId: image.assetId, mimeType: image.mimeType },
    );
  }
  return content;
}

export function getMessageText(message: ChatMessageType) {
  if (message.role === 'user') {
    const imageNames = (message.images ?? []).map(image => `<${image.name}>`).join(' ');
    return [message.content, imageNames].filter(Boolean).join('\n');
  }
  if (message.role === 'assistant' || message.role === 'thinking') return message.content;
  if (message.role === 'error') return '';
  if (message.role === 'tool') return message.status === 'error' ? '工具调用失败' : message.output || JSON.stringify(message.input, null, 2);
  return '';
}

export type ChatSessionCommand =
  | { kind: 'select'; sessionId: string }
  | { kind: 'new' }
  | { kind: 'deleted'; sessionId: string }
  | { kind: 'title'; sessionId: string; title: string }
