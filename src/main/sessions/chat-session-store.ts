import path from 'path'
import { Type } from 'typebox'
import { SessionManager } from '@earendil-works/pi-coding-agent'
import type { ChatImageAttachment, ChatSessionMeta } from '../../shared/app-contracts'
import { TITLE_MAX_LENGTH } from '../../shared/title-constants'
import { chatImageAttachmentSchema } from './chat-input-schema'
import { parseSchema } from '../../shared/pi-schema'
import { saveChatImageAssets } from './chat-image-assets'
import { piSessionDirectory } from './pi-session-store'

export async function listChatSessions(root: string): Promise<ChatSessionMeta[]> {
  const sessions = await SessionManager.list(path.resolve(root), piSessionDirectory(root))
  return sessions.map(session => ({ id: session.id, title: session.name ?? '新会话',
    createdAt: session.created.toISOString(), updatedAt: session.modified.toISOString() }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

export function validateSessionTitle(rawTitle: string): string {
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : ''
  if (!title) throw new Error('标题不能为空')
  if (Array.from(title).length > TITLE_MAX_LENGTH) throw new Error('会话标题不能超过 ' + TITLE_MAX_LENGTH + ' 个字符')
  return title
}

export async function saveChatAssets(root: string, id: string, rawImages: unknown): Promise<{ success: boolean; error?: string }> {
  try {
    await saveChatImageAssets(root, id, parseSchema(Type.Array(chatImageAttachmentSchema), rawImages) as ChatImageAttachment[])
    return { success: true }
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : String(error) } }
}
