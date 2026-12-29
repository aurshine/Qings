import { getTurnChangeSummary, readTurnChangeFile } from '../project/turn-change-store'
import { revertTurnChanges } from '../project/revert-turn-changes'
import type { AiChatParams, ChatSteeringInput } from '../../shared/ai-contracts'
import type { TurnChangeRevertResult } from '../../shared/turn-changes'
import { handleTrustedIpc } from '../desktop/window'
import { type MemoryCallbacks, abortChat, chat, generateChatTitle, steerChat } from '../llm/conversation'
import { requireOpenedProjectPath, publishProjectResourceChanged } from '../desktop/project-context'
import { recordTokenUsage } from '../project/token-usage-store'
import { randomUUID } from 'crypto'
import { logError, logInfo, withProjectLogContext } from '../desktop/debug-log'

function safelyRecordUsage(root: string, record: Parameters<typeof recordTokenUsage>[1]): void {
  try {
    recordTokenUsage(root, record)
    logInfo('agent.usage.saved', { id: record.id, source: record.source, model: record.model, totalTokens: record.usage.usage.totalTokens })
  }
  catch (error) { logError('agent.usage.save', error, { id: record.id, source: record.source }) }
}

export function memoryCallbacks(root: string, projectPath: string, sender: Electron.WebContents): MemoryCallbacks {
  return {
    onUsage: (usage, model) => safelyRecordUsage(root, {
      id: 'memory:' + randomUUID(), occurredAt: Date.now(), ...model, source: 'memory', usage,
    }),
    onError: message => {
      if (!sender.isDestroyed()) sender.send('ai:memory-error', { projectPath, message })
    },
    onResourceChange: change => publishProjectResourceChanged(sender, projectPath, change, 'agent'),
  }
}

export function registerChatHandlers(): void {
  handleTrustedIpc('ai:turnChangeSummary', (_event, projectRef: string, id: string) => getTurnChangeSummary(requireOpenedProjectPath(projectRef), id))
  handleTrustedIpc('ai:turnChangeFile', (_event, projectRef: string, id: string, path: string, projection?: 'content') => readTurnChangeFile(requireOpenedProjectPath(projectRef), id, path, projection))
  handleTrustedIpc('ai:revertTurnChanges', async (event, projectRef: string, id: string, path?: string): Promise<TurnChangeRevertResult> => {
    const root = requireOpenedProjectPath(projectRef)
    return revertTurnChanges(root, id, path).then(({ summary, notifications }) => {
      for (const change of notifications) publishProjectResourceChanged(event.sender, projectRef, change)
      return { summary }
    }, error => ({ error: error instanceof Error ? error.message : String(error) }))
  })
  handleTrustedIpc('ai:generateChatTitle', (_event, params: import('../../shared/ai-contracts').GenerateChatTitleParams) => {
    const root = requireOpenedProjectPath(params.projectPath)
    return withProjectLogContext(root, () => generateChatTitle(root, params, (usage, model) => {
      safelyRecordUsage(root, { id: `title:${randomUUID()}`, occurredAt: Date.now(), ...model, source: 'title', usage })
    }))
  })
  handleTrustedIpc('ai:chat', (event, params: AiChatParams) => {
    const projectRoot = requireOpenedProjectPath(params.projectPath)
    return withProjectLogContext(projectRoot, () => chat(projectRoot, params, (channel, payload) => {
      if (channel === 'ai:resource-changed' && 'scope' in payload) {
        publishProjectResourceChanged(event.sender, params.projectPath, payload, 'agent')
        return
      }
      if (!event.sender.isDestroyed()) event.sender.send(channel, payload)
    }, (requestId, usage, model) => {
      const id = model.provider === params.provider && model.model === params.model
        ? `chat:${requestId}` : `chat-model:${JSON.stringify([requestId, model.provider, model.model])}`
      safelyRecordUsage(projectRoot, { id, occurredAt: Date.now(), ...model, source: 'chat', usage })
    }, memoryCallbacks(projectRoot, params.projectPath, event.sender)))
  })
  handleTrustedIpc('ai:chat:steer', (_event, params: ChatSteeringInput) =>
    steerChat(requireOpenedProjectPath(params.projectPath), params))
  handleTrustedIpc('ai:chat:abort', (_event, requestId: string) => abortChat(requestId))
}
