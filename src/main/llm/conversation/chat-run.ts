import type { ResourceChange as ResourceChangedPayload } from '../../../shared/project-ref'
import { beginTurnChanges } from '../../project/turn-change-store'
import { randomUUID } from 'crypto'
import { serializeAIError } from '../ai-error'
import { REQUEST_ID_PREFIX } from './constants'
import type { AiChatParams, AiChatResult, UsageReport, AiChatStreamEventData, AiChatStreamEndData } from '../../../shared/ai-contracts'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { addTokenUsage } from '../../../shared/token-usage'
import { ConversationSession } from './conversation-session'
import { prepareConversationTurn } from './conversation-turn'
import { cancelBackgroundMemory, startMemoryTurn, scheduleBackgroundMemory, type BackgroundMemoryOptions, type MemoryMessage } from './background-memory'
import { logError, logInfo, logWarn } from '../../desktop/debug-log'
import { formatDiagnosticMessage } from '../../../shared/diagnostic-text'

type ChatEventSink = <K extends keyof ChatEvents>(channel: K, payload: ChatEvents[K]) => void
interface ChatEvents {
  'ai:resource-changed': ResourceChangedPayload
  'ai:chat-stream:chunk': AiChatStreamEventData
  'ai:chat-stream:end': AiChatStreamEndData
}

const activeRuns = new Map<string, { root: string; controller: AbortController; completion: Promise<UsageReport | undefined> }>()

/** Includes preparation, child tools and durable run finalization. */
export function hasRunningChats(root?: string): boolean {
  if (root === undefined) return activeRuns.size > 0
  return [...activeRuns.values()].some(run => run.root === root)
}

export async function chat(currentRootPath: string | null, params: AiChatParams, send: ChatEventSink,
  persistUsage?: (requestId: string, usage: UsageReport, model: ProjectModelRef) => void,
  memory?: Pick<BackgroundMemoryOptions, 'onUsage' | 'onError'>): Promise<AiChatResult> {
  const requestId = params.requestId || REQUEST_ID_PREFIX + randomUUID()
  const startedAt = Date.now()
  const mainModel = { provider: params.provider, model: params.model }
  logInfo('agent.chat.start', { requestId, sessionId: params.sessionId, ...mainModel, stream: !!params.stream, hasProject: !!currentRootPath })
  const controller = new AbortController()
  const { signal } = controller
  try {
    if (activeRuns.has(requestId)) throw new Error('请求正在运行')
    if (!currentRootPath || !params.sessionId || !params.userMessageId) throw new Error('对话缺少项目、会话或用户轮次标识')
    if (!params.input || Object.hasOwn(params, 'messages')) throw new Error('对话仅接受本轮用户消息；原生历史由主进程持有')
  } catch (error) {
    return { stream: false, response: null, error: describeFailure(error) }
  }

  const { promise: completion, resolve: settle } = Promise.withResolvers<UsageReport | undefined>()
  activeRuns.set(requestId, { root: currentRootPath, controller, completion })
  const publish: ChatEventSink = (channel, payload) => {
    try { send(channel, payload) }
    catch (error) { logError('agent.chat.notification', error, { requestId, channel }) }
  }
  const usageByModel = new Map<string, { model: ProjectModelRef; usage: UsageReport }>()
  let session: ConversationSession | undefined
  let editedMemory = false
  let turnChanges: ReturnType<typeof beginTurnChanges> | undefined
  let runTurn: Awaited<ReturnType<typeof prepareConversationTurn>>
  try {
    const owner = await ConversationSession.open(currentRootPath, params.sessionId)
    turnChanges = beginTurnChanges(currentRootPath, requestId)
    const input = await owner.start(requestId, params.input, params.inputMetadata, params.sessionTitle)
    if (memory) startMemoryTurn(owner.root, params.sessionId)
    session = owner
    runTurn = await prepareConversationTurn(session, {
      params, input, signal,
      onFilesCommitted: files => {
        turnChanges!.record(files)
        if (files.some(file => file.path.startsWith('/memory/'))) {
          editedMemory = true
          void cancelBackgroundMemory(owner.root, true)
        }
      },
      onResourceChange: payload => publish('ai:resource-changed', payload),
      onUsage: (usage, model = mainModel) => {
        const key = JSON.stringify([model.provider, model.model])
        usageByModel.set(key, { model, usage: addTokenUsage(usageByModel.get(key)?.usage, usage) })
      },
    })
  } catch (error) {
    return finish(false, undefined, describeFailure(error))
  }

  const stream = !!params.stream
  const result = runTurn(stream ? chunk => publish('ai:chat-stream:chunk', { requestId, chunk }) : undefined).then(
    turn => finish(stream, turn),
    error => finish(stream, undefined, describeFailure(error)),
  )
  if (!stream) return result
  void result.catch(error => logError('agent.chat.finish', error, { requestId }))
  return { stream: true, requestId }

  function describeFailure(error: unknown) {
    if (!signal.aborted) logError('agent.chat', error, { requestId, ...mainModel })
    const { type, message } = serializeAIError(error)
    return { type, message: formatDiagnosticMessage(message, 'AI 回复失败') }
  }

  function finish(stream: boolean, turn?: Awaited<ReturnType<ConversationSession['runTurn']>>,
    failure?: { type: string; message: string }): AiChatResult {
    const status = () => signal.aborted ? 'stopped' : failure ? 'failed' : 'completed'
    const saveFailed = (area: string, error: unknown, fallback: string) => {
      logError(area, error, { requestId })
      const message = formatDiagnosticMessage(error, fallback)
      failure = failure ? { ...failure, message: `${failure.message}\n${message}` } : { type: 'unknown', message }
    }
    let usage: UsageReport | undefined
    try {
      if (stream && !signal.aborted) publish('ai:chat-stream:chunk', { requestId, chunk: { type: 'phase', phase: 'finalizing' } })
      for (const record of usageByModel.values()) {
        usage = addTokenUsage(usage, record.usage)
        try { persistUsage?.(requestId, record.usage, record.model) }
        catch (error) { saveFailed('agent.chat.usage', error, '保存用量失败') }
      }
      try { turnChanges?.finish(status()) }
      catch (error) { saveFailed('agent.chat.changeSet', error, '保存本轮修改记录失败') }
      let messages: MemoryMessage[] = []
      if (memory && session && status() === 'completed' && !editedMemory) {
        try { messages = session.memoryMessages(requestId) }
        catch (error) {
          logError('agent.memory.context', error, { requestId })
          try { memory.onError('无法读取后台记忆所需的会话与改稿记录') }
          catch (notificationError) { logError('agent.memory.notification', notificationError, { requestId }) }
        }
      }
      try { session?.finish(status(), failure?.message, messages.length > 0) }
      catch (error) { saveFailed('agent.session.finish', error, '保存会话失败') }
      if (memory && session && status() === 'completed' && messages.length) {
        scheduleBackgroundMemory({
          ...memory, root: session.root, requestId, sessionId: session.id, fallback: mainModel, messages,
          onResourceChange: payload => publish('ai:resource-changed', payload),
        })
      }
    } finally {
      activeRuns.delete(requestId)
      settle(usage)
    }

    const terminalStatus = status()
    const assistant = turn?.assistant
    const stopReason = assistant?.stopReason
    if (stream) {
      if (failure && terminalStatus === 'failed') {
        publish('ai:chat-stream:chunk', { requestId, chunk: { error: failure.type, message: failure.message } })
      }
      publish('ai:chat-stream:end', { requestId, usage, stopReason, status: terminalStatus })
    }
    logInfo('agent.chat.end', { requestId, status: terminalStatus, stopReason, durationMs: Date.now() - startedAt, toolCalls: turn?.toolCallsExecuted })
    if (failure) return { stream: false, response: null, error: failure }
    return { stream: false, response: { id: assistant?.responseId ?? '', message: assistant ?? null, usage, stopReason } }
  }
}

export async function abortChat(requestId: string) {
  const run = activeRuns.get(requestId)
  if (!run) return undefined
  logWarn('agent.chat.abort', { requestId })
  run.controller.abort()
  return run.completion
}
