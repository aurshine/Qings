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
import { logError, logInfo, logWarn } from '../../desktop/debug-log'
import { formatDiagnosticMessage } from '../../../shared/diagnostic-text'

type ChatEventSink = <K extends keyof ChatEvents>(channel: K, payload: ChatEvents[K]) => void
interface ChatEvents {
  'ai:resource-changed': ResourceChangedPayload
  'ai:chat-stream:chunk': AiChatStreamEventData
  'ai:chat-stream:end': AiChatStreamEndData
}

const activeStreams = new Map<string, { controller: AbortController; completion: Promise<UsageReport | undefined> }>()

/** Includes preparation, child tools and durable run finalization. */
export function hasRunningChats(): boolean {
  return activeStreams.size > 0
}

export async function chat(currentRootPath: string | null, params: AiChatParams, send: ChatEventSink,
  persistUsage?: (requestId: string, usage: UsageReport, model: ProjectModelRef) => void): Promise<AiChatResult> {
  const requestId = params.requestId || REQUEST_ID_PREFIX + randomUUID()
  const startedAt = Date.now()
  logInfo('agent.chat.start', { requestId, sessionId: params.sessionId, model: params.model, provider: params.provider, stream: !!params.stream,  hasProject: !!currentRootPath })
  let sessionOwner: ConversationSession | undefined
  let sessionStarted = false
  let turnChanges: ReturnType<typeof beginTurnChanges> | undefined
  const controller = new AbortController()
  let registered = false
  let observedUsage: UsageReport | undefined
  const mainModel = { provider: params.provider, model: params.model }
  const usageByModel = new Map<string, { model: ProjectModelRef; usage: UsageReport }>()
  const saveUsage = () => {
    for (const { model, usage } of usageByModel.values()) persistUsage?.(requestId, usage, model)
  }
  let finishRun!: (usage: UsageReport | undefined) => void
  const completion = new Promise<UsageReport | undefined>(resolve => { finishRun = resolve })
  try {
    if (activeStreams.has(requestId)) throw new Error('请求正在运行')
    if (!currentRootPath || !params.sessionId || !params.userMessageId) throw new Error('对话缺少项目、会话或用户轮次标识')
    if (!params.input || Object.hasOwn(params, 'messages')) throw new Error('对话仅接受本轮用户消息；原生历史由主进程持有')
    activeStreams.set(requestId, { controller, completion })
    registered = true
    const session = sessionOwner = await ConversationSession.open(currentRootPath, params.sessionId)
    turnChanges = beginTurnChanges(currentRootPath, requestId)
    const input = await session.start(requestId, params.input, params.inputMetadata, params.sessionTitle)
    sessionStarted = true
    const runTurn = await prepareConversationTurn(session, {
      params, input, onFilesCommitted: turnChanges.record,
      signal: controller.signal,
      onResourceChange: payload => send('ai:resource-changed', payload),
      onUsage: (usage, model = mainModel) => {
        observedUsage = addTokenUsage(observedUsage, usage)
        const key = JSON.stringify([model.provider, model.model])
        usageByModel.set(key, { model, usage: addTokenUsage(usageByModel.get(key)?.usage, usage) })
      },
    })

    if (!params.stream) {
      const { assistant, toolCallsExecuted } = await runTurn()
      const status = controller.signal.aborted ? 'stopped' : 'completed'
      turnChanges.finish(status)
      await session.finish(status)
      sessionStarted = false
      saveUsage()
      activeStreams.delete(requestId)
      finishRun(observedUsage)
      logInfo('agent.chat.end', { requestId, status, durationMs: Date.now() - startedAt, toolCalls: toolCallsExecuted })
      return { stream: false, response: { id: assistant?.responseId ?? '', message: assistant ?? null, usage: observedUsage, stopReason: assistant?.stopReason } } as const
    }

    ;(async () => {
      let stopReason: AiChatStreamEndData['stopReason']
      let failed = false
      let failureMessage: string | undefined
      let failureType = 'unknown'
      try {
        const { assistant } = await runTurn(chunk => {
          if (!activeStreams.has(requestId)) return
          send('ai:chat-stream:chunk', { requestId, chunk })
        })
        stopReason = assistant?.stopReason
      } catch (error) {
        failed = true
        if (!controller.signal.aborted) logError('agent.chat.stream', error, { requestId, model: params.model, provider: params.provider })
        if (!controller.signal.aborted && activeStreams.has(requestId)) {
          const aiError = serializeAIError(error)
          failureType = aiError.type
          failureMessage = formatDiagnosticMessage(aiError.message, 'AI 回复失败')
        }
      } finally {
        const finalUsage = observedUsage
        if (!controller.signal.aborted && activeStreams.has(requestId)) {
          send('ai:chat-stream:chunk', { requestId, chunk: { type: 'phase', phase: 'finalizing' } })
        }
        try { saveUsage() }
        catch (error) {
          failed = true; logError('agent.chat.usage', error, { requestId })
          failureMessage = [failureMessage, formatDiagnosticMessage(error, '保存用量失败')].filter(Boolean).join('\n')
        }
        try {
          turnChanges?.finish(controller.signal.aborted ? 'stopped' : failed ? 'failed' : 'completed')
        } catch (error) {
          failed = true
          logError('agent.chat.changeSet', error, { requestId })
          failureMessage = [failureMessage, formatDiagnosticMessage(error, '保存本轮修改记录失败')].filter(Boolean).join('\n')
        }
        try { await session.finish(controller.signal.aborted ? 'stopped' : failed ? 'failed' : 'completed', failureMessage); sessionStarted = false }
        catch (error) {
          failed = true; logError('agent.session.finish', error, { requestId })
          failureMessage = [failureMessage, formatDiagnosticMessage(error, '保存会话失败')].filter(Boolean).join('\n')
        }
        if (activeStreams.has(requestId)) {
          if (failureMessage && !controller.signal.aborted) send('ai:chat-stream:chunk', { requestId, chunk: { error: failureType, message: failureMessage } })
          activeStreams.delete(requestId)
          send('ai:chat-stream:end', { requestId, usage: finalUsage, stopReason, status: controller.signal.aborted ? 'stopped' : failed ? 'failed' : 'completed' })
        }
        logInfo('agent.chat.end', { requestId, status: controller.signal.aborted ? 'stopped' : failed ? 'failed' : 'completed', stopReason, durationMs: Date.now() - startedAt })
        finishRun(finalUsage)
      }
    })()
    return { stream: true, requestId } as const
  } catch (error) {
    const aiError = serializeAIError(error)
    const failureMessage = formatDiagnosticMessage(aiError.message, 'AI 回复失败')
    try { turnChanges?.finish(controller.signal.aborted ? 'stopped' : 'failed') }
    catch (saveError) { logError('agent.chat.changeSet', saveError, { requestId }) }
    if (sessionStarted) {
      try { await sessionOwner!.finish(controller.signal.aborted ? 'stopped' : 'failed', failureMessage) }
      catch (saveError) { logError('agent.session.finish', saveError, { requestId }) }
    }
    logError('agent.chat', error, { requestId, model: params.model, provider: params.provider })
    saveUsage()
    if (registered) activeStreams.delete(requestId)
    finishRun(observedUsage)
    return { stream: false, response: null, error: { type: aiError.type, message: failureMessage } }
  }
}

export async function abortChat(requestId: string) {
  const stream = activeStreams.get(requestId)
  if (stream) {
    logWarn('agent.chat.abort', { requestId })
    stream.controller.abort()
    return stream.completion
  }
  return undefined
}
