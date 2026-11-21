import { getTurnChangeSummary, readTurnChangeFile } from '../project/turn-change-store'
import type { AiChatParams } from '../../shared/ai-contracts'
import { handleTrustedIpc } from '../desktop/window'
import { abortChat, chat, generateChatTitle } from '../llm/conversation'
import { requireOpenedProjectPath, publishProjectResourceChanged } from '../desktop/project-context'
import { recordTokenUsage } from '../project/token-usage-store'
import { randomUUID } from 'crypto'
import { logError, logInfo, withProjectLogContext } from '../desktop/debug-log'

function safelyRecordUsage(root: string | null, record: Parameters<typeof recordTokenUsage>[1]): void {
  if (!root) return
  try {
    recordTokenUsage(root, record)
    logInfo('agent.usage.saved', { id: record.id, source: record.source, model: record.model, totalTokens: record.usage.usage.totalTokens })
  }
  catch (error) { logError('agent.usage.save', error, { id: record.id, source: record.source }) }
}

export function registerChatHandlers(): void {
  handleTrustedIpc('ai:turnChangeSummary', (_event, projectRef: string, id: string) => getTurnChangeSummary(requireOpenedProjectPath(projectRef), id))
  handleTrustedIpc('ai:turnChangeFile', (_event, projectRef: string, id: string, path: string) => readTurnChangeFile(requireOpenedProjectPath(projectRef), id, path))
  handleTrustedIpc('ai:generateChatTitle', (_event, params: import('../../shared/ai-contracts').GenerateChatTitleParams) => {
    const root = requireOpenedProjectPath(params.projectPath)
    return withProjectLogContext(root, () => generateChatTitle(root, params, usage => {
      safelyRecordUsage(root, { id: `title:${randomUUID()}`, occurredAt: Date.now(), provider: params.provider, model: params.model, source: 'title', usage })
    }))
  })
  handleTrustedIpc('ai:chat', (event, params: AiChatParams) => {
    const projectRoot = requireOpenedProjectPath(params.projectPath)
    return withProjectLogContext(projectRoot, () => chat(projectRoot, params, (channel, payload) => {
      if (channel === 'ai:resource-changed' && 'scope' in payload) {
        publishProjectResourceChanged(event.sender, projectRoot, payload)
        return
      }
      if (!event.sender.isDestroyed()) event.sender.send(channel, payload)
    }, (requestId, usage) => {
      safelyRecordUsage(projectRoot, { id: `chat:${requestId}`, occurredAt: Date.now(), provider: params.provider, model: params.model, source: 'chat', usage })
    }))
  })
  handleTrustedIpc('ai:chat:abort', (_event, requestId: string) => abortChat(requestId))
}
