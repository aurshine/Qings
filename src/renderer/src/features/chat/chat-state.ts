export { applyChunk, cloneMessagesForUpdate } from '../../../../shared/chat-projection'
import type { ChatTurnInput, ChatImageAttachment, ChatMessage as ChatMessageType, ChatSession, TokenUsage } from '../../global'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import { addTokenUsage, emptyUsage } from '../../../../shared/token-usage'
import type { AiChatStreamEndData } from '../../../../shared/ai-contracts'
import type { ChatBodyPart } from '../../../../shared/app-contracts'
import { chatImageLabel, nameNewChatImages, renderChatBody } from '../../../../shared/chat-image-references'

// Anchor review to the last visible message of each user turn, including failed/stopped turns.
export function turnReviewAnchors(messages: ChatMessageType[]): Map<string, string> {
  const anchors = new Map<string, string>()
  let requestId: string | undefined
  let lastMessageId: string | undefined
  for (const message of messages) {
    if (message.role === 'user' && !message.steeringId) {
      if (requestId && lastMessageId) anchors.set(lastMessageId, requestId)
      requestId = message.requestId
    }
    lastMessageId = message.id
  }
  if (requestId && lastMessageId) anchors.set(lastMessageId, requestId)
  return anchors
}

export function prepareUserTurn({ session, text, annotations, images, context, bodyParts, attachedImageIds }: {
  session: ChatSession
  text: string
  annotations?: string
  images: ChatImageAttachment[]
  context: string
  bodyParts?: ChatBodyPart[]
  attachedImageIds?: string[]
}): { session: ChatSession; isFirstMessage: boolean } {
  const previousMessages = session.messages
  const nextImageNumber = session.nextImageNumber ?? 1
  const unnamed = new Set(images.filter(image => !image.name).map(image => image.assetId))
  const attached = attachedImageIds ?? images.map(image => image.assetId)
  const names = nameNewChatImages(attached.filter(id => unnamed.has(id)), nextImageNumber)
  const namedImages = images.map(image => ({ ...image, name: names.get(image.assetId) ?? image.name }))
  const userMessage: ChatMessageType = {
    id: genId(), role: 'user', content: text, timestamp: Date.now(),
    resolvedContext: context || undefined,
    images: namedImages.length ? namedImages : undefined,
  }
  const expanded = expandSelectedText(userMessage.content, userMessage.resolvedContext ?? '')
  userMessage.content = expanded.content
  userMessage.resolvedContext = expanded.context || undefined
  if (images.length) {
    userMessage.bodyParts = bodyParts?.map(part => part.type === 'text' ? { ...part, text: expandSelectedText(part.text, context).content } : part)
      ?? [{ type: 'text', text: expanded.content }]
    userMessage.attachedImageIds = attached
    userMessage.content = renderChatBody(userMessage.bodyParts, id => namedImages.find(image => image.assetId === id)?.name ?? '图片')
  }
  // Excerpts are literal text. Never substitute selection mentions inside a manuscript.
  if (annotations) {
    const suffix = (userMessage.content ? '\n\n' : '') + annotations
    userMessage.content += suffix
    userMessage.bodyParts?.push({ type: 'text', text: suffix })
  }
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
      nextImageNumber: nextImageNumber + names.size,
      outputTokensPerSecond: undefined,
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
    messages: finalizeInterruptedMessages(session.messages, result.status),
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

const INTERRUPTED_RUN_MESSAGE = '上次运行已中断，未收到完成事件';

export function finalizeInterruptedMessages(messages: ChatMessageType[], runStatus?: AiChatStreamEndData['status']): ChatMessageType[] {
  return messages.map(message => {
    if (message.role === 'model_retry' && message.status === 'running') {
      return { ...message, status: runStatus === 'stopped' ? 'stopped' : runStatus === 'failed' ? 'error' : 'interrupted' };
    }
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
  return { ...session, runStatus: session.runStatus === 'running' ? 'interrupted' : session.runStatus, runPhase: undefined, messages: finalizeInterruptedMessages(session.messages) };
}

export function buildUserAiContent(message: ChatMessageType): ChatTurnInput['content'] {
  if (message.role !== 'user') return '';
  const images = message.images ?? [];
  if (!images.length) return buildUserContentWithContext(message);
  return images.map(image => ({ type: 'image_asset', assetId: image.assetId, mimeType: image.mimeType }));
}

export function attachedChatImages(message: Extract<ChatMessageType, { role: 'user' }>) {
  const images = message.images ?? [];
  return message.attachedImageIds?.flatMap(id => images.filter(image => image.assetId === id)) ?? images;
}

export function getMessageText(message: ChatMessageType) {
  if (message.role === 'user') {
    const imageNames = attachedChatImages(message).map(image => chatImageLabel(image.name)).join(' ');
    return [message.content, imageNames].filter(Boolean).join('\n');
  }
  if (message.role === 'assistant' || message.role === 'thinking') return message.content;
  if (message.role === 'error') return '';
  if (message.role === 'tool') return message.status === 'error' ? '工具调用失败' : message.output || JSON.stringify(message.input, null, 2);
  return '';
}

export type ChatSessionCommand =
  | { kind: 'select'; sessionId: string; messageId?: string }
  | { kind: 'new' }
  | { kind: 'deleted'; sessionId: string }
  | { kind: 'title'; sessionId: string; title: string }
