import { Agent, type AgentTool } from '@earendil-works/pi-agent-core'
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai'
import type { TObject } from 'typebox'
import type { SubagentStep } from '../../../shared/app-contracts'
import type { UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import type { SubagentTrace, SubagentUpdate } from '../../../shared/tool-result'
import { stageUsage } from '../../../shared/token-usage'
import { createAuxiliaryModelRouter } from '../models/auxiliary-model-router'
import { chatGPTStreamIntent } from '../models/chatgpt-provider'
import type { ProjectModel } from '../models/model-resolver'
import { installPiToolResultBoundary } from '../runtime/pi-tool-result-boundary'
import { recordSubagentTool } from './subagent-trace'

export interface SubagentRunOptions {
  root: string
  model: ProjectModel
  read?: AgentTool<TObject>
  onUsage: (usage: UsageReport, model: ProjectModelRef) => void
}

export async function runSubagent({ root, model: parent, read, onUsage }: SubagentRunOptions,
  task: string, signal?: AbortSignal, update?: (update: SubagentUpdate) => void): Promise<{ trace: SubagentTrace; report: string; error?: string }> {
  const trace: SubagentTrace = { steps: [], reads: [] }
  let activeModel: ProjectModelRef | undefined
  let report = ''
  let note = ''
  const publishNote = () => {
    if (!note.trim()) return
    const step: SubagentStep = { role: 'assistant', id: 'note:' + trace.steps.length, content: note }
    note = ''
    trace.steps.push(step)
    update?.({ subagentStep: step })
  }

  try {
    const route = createAuxiliaryModelRouter(root, { provider: parent.model.provider, model: parent.model.id }, {}, parent)
    const initial = await route.resolve(signal)
    // Agent uses the supplied task and tool declarations without the coding assistant's default prompt.
    const agent = new Agent({
      initialState: { model: initial.model, tools: read ? [read] : [] },
      streamFn: async (_model, context, request) => {
        const { message, reason } = await route.run(async (config, requestSignal) => {
          const model = config.model
          const identity = { provider: model.provider, model: model.id }
          if (activeModel?.provider !== identity.provider || activeModel?.model !== identity.model) {
            activeModel = identity
            update?.({ subagentModel: identity })
          }
          const reasoning = config.reasoningEffort
          const response = config.runtime.streamSimple(model, context, {
            ...config.options, env: {}, signal: requestSignal, maxRetries: 0, cacheRetention: 'none',
            timeoutMs: config.options.timeoutMs ?? parent.options.timeoutMs,
            reasoning: reasoning === 'off' ? undefined : reasoning, ...chatGPTStreamIntent(reasoning),
          })
          // Keep failed attempts out of the child's transcript while accounting for their usage.
          for await (const _ of response) { /* Drain the provider stream. */ }
          const message = await response.result()
          onUsage(stageUsage(message.usage, 'conversation:subagent'), identity)
          if (message.stopReason === 'error' || message.stopReason === 'aborted' || message.stopReason === 'pending') {
            throw new Error(message.errorMessage || '子任务模型请求失败')
          }
          return { message, reason: message.stopReason }
        }, request?.signal)
        const stream = createAssistantMessageEventStream()
        stream.push({ type: 'done', reason, message })
        return stream
      },
    })
    const restore = installPiToolResultBoundary(agent, root)
    const unsubscribe = agent.subscribe(event => {
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        publishNote()
        note = event.message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
        if (note.trim()) report = note
      }
      if (event.type === 'tool_execution_start' || event.type === 'tool_execution_end') {
        publishNote()
        const step = recordSubagentTool(trace, event)
        if (step) update?.({ subagentStep: step })
        if (event.type === 'tool_execution_end' && event.result.usage && activeModel) {
          onUsage(stageUsage(event.result.usage, 'conversation:subagent:tools'), activeModel)
        }
      }
    })
    const abort = () => agent.abort()
    signal?.addEventListener('abort', abort, { once: true })
    try {
      signal?.throwIfAborted()
      await agent.prompt(task)
      signal?.throwIfAborted()
      const final = agent.state.messages.findLast(message => message.role === 'assistant')
      if (final?.stopReason !== 'stop' || !note.trim()) {
        throw new Error(final?.errorMessage || agent.state.errorMessage || '子任务未完成报告')
      }
      trace.model = { provider: final.provider, model: final.model }
      return { trace, report: note }
    } finally {
      unsubscribe()
      restore()
      signal?.removeEventListener('abort', abort)
    }
  } catch (error) {
    for (const step of trace.steps) {
      if (step.role === 'tool' && step.status === 'running') {
        step.status = 'error'
        step.error = '执行中断，未收到工具回执'
      }
    }
    return { trace, report, error: signal?.aborted ? '[CANCELLED] 子任务已取消' : error instanceof Error ? error.message : String(error) }
  }
}
