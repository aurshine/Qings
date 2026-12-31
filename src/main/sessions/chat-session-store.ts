import { readFile } from 'node:fs/promises'
import path from 'path'
import { Type } from 'typebox'
import { chatSearchPattern, type ChatSearchHit } from '../../shared/chat-search'
import { collectBranchMatches } from './pi-session-projection'
import { parseSessionEntries, SessionManager, type SessionEntry } from '@earendil-works/pi-coding-agent'
import type { ChatImageAttachment, ChatSessionMeta } from '../../shared/app-contracts'
import { validateTitleLength } from '../../shared/title-constants'
import { chatImageAttachmentSchema } from './chat-input-schema'
import { parseSchema } from '../../shared/pi-schema'
import { saveChatImageAssets } from './chat-image-assets'
import { piSessionDirectory, piSessionFiles } from './pi-session-store'

export async function listChatSessions(root: string): Promise<ChatSessionMeta[]> {
  const sessions = await SessionManager.list(path.resolve(root), piSessionDirectory(root))
  return sessions.map(session => ({ id: session.id, title: session.name ?? '新会话',
    createdAt: session.created.toISOString(), updatedAt: session.modified.toISOString() }))
}

export async function searchChatMessages(root: string, query: string, signal?: AbortSignal): Promise<ChatSearchHit[]> {
  const needle = query.trim()
  if (!needle || signal?.aborted) return []
  const pattern = chatSearchPattern(needle)
  const matches: ChatSearchHit[] = []
  for (const file of piSessionFiles(root)) {
    if (signal?.aborted) return []
    const data = await readFile(file, { encoding: 'utf8', signal }).catch((error: NodeJS.ErrnoException) => {
      if (signal?.aborted || error.code === 'ENOENT') return ''
      throw error
    })
    if (signal?.aborted) return []
    const entries = parseSessionEntries(data)
    const header = entries[0]
    if (header?.type !== 'session') continue
    // Pi appends parents before children. Follow the last entry back to the root
    // without opening a writable manager or materializing attachments.
    const branch: SessionEntry[] = []
    for (let i = entries.length - 1; i > 0; i--) {
      const entry = entries[i]
      if (entry.type === 'session' || (branch.length && entry.id !== branch.at(-1)?.parentId)) continue
      branch.push(entry)
      if (!entry.parentId) break
    }
    collectBranchMatches(branch.reverse(), header.id, pattern, matches)
  }
  return matches
}

export function validateSessionTitle(rawTitle: string): string {
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : ''
  if (!title) throw new Error('标题不能为空')
  validateTitleLength(title, '会话标题')
  return title
}

export async function saveChatAssets(root: string, id: string, rawImages: unknown): Promise<{ success: boolean; error?: string }> {
  try {
    await saveChatImageAssets(root, id, parseSchema(Type.Array(chatImageAttachmentSchema), rawImages) as ChatImageAttachment[])
    return { success: true }
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : String(error) } }
}
