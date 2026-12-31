import type { SummarizeModel } from '@mastra/memory'
import type { UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { stageUsage } from '../../../shared/token-usage'
import { sha256Hex } from '../../desktop/content-hash'
import { createAuxiliaryModelRouter } from '../models/auxiliary-model-router'
import type { MemoryMessage } from '../conversation/background-memory'

type ObserverModel = Extract<SummarizeModel, { specificationVersion: 'v2' }>

export function createMemoryExtractor(root: string, fallback: ProjectModelRef, signal: AbortSignal,
  onUsage: (usage: UsageReport, model: ProjectModelRef) => void) {
  const route = createAuxiliaryModelRouter(root, 'memory', fallback, { timeout: 45_000, max_tokens: 4096 })
  // All observers in a project share a prefix, independent of the main chat's tools and journal.
  const sessionId = sha256Hex('memory\0' + root)
  return async (instructions: string, messages: readonly MemoryMessage[], context?: unknown): Promise<unknown> => {
    signal.throwIfAborted()
    const { Extractor, summarizeConversation } = await import('@mastra/memory')
    signal.throwIfAborted()
    // Mastra can retry malformed observations. Only the project router may replay a model request.
    let requested = false
    const model: ObserverModel = {
      specificationVersion: 'v2', provider: 'qings', modelId: 'memory', supportedUrls: {},
      async doGenerate() { throw new Error('记忆观察器需要流式接口') },
      async doStream({ prompt }) {
        if (requested) throw new Error('记忆观察结果格式错误')
        requested = true
        const systemPrompt = prompt.flatMap(m => m.role === 'system' ? [m.content] : []).join('\n')
        const content = prompt.flatMap(m => m.role === 'user'
          ? m.content.flatMap(part => part.type === 'text' ? [part.text] : []) : []).join('')
        const result = await route.run(async (config, requestSignal, timeoutMs) => {
          const response = await config.runtime.completeSimple(config.model, {
            systemPrompt, messages: [{ role: 'user', content, timestamp: Date.now() }],
          }, { ...config.options, sessionId, cacheRetention: 'short', signal: requestSignal, timeoutMs, maxRetries: 0 })
          onUsage(stageUsage(response.usage, 'memory'), { provider: config.model.provider, model: config.model.id })
          requestSignal?.throwIfAborted()
          if (response.stopReason !== 'stop') throw new Error(response.errorMessage || '记忆提取未完成')
          return response
        }, signal)
        const delta = result.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')
        const { input: inputTokens, output: outputTokens, totalTokens } = result.usage
        return { stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'text-start', id: 'memory' })
            controller.enqueue({ type: 'text-delta', id: 'memory', delta })
            controller.enqueue({ type: 'text-end', id: 'memory' })
            controller.enqueue({ type: 'finish', finishReason: 'stop', usage: { inputTokens, outputTokens, totalTokens } })
            controller.close()
          },
        }) }
      },
    }
    const result = await summarizeConversation({
      model, abortSignal: signal,
      messages: [
        { id: 'project-memory', role: 'assistant', createdAt: new Date(),
          content: { format: 2, parts: [{ type: 'text', text: JSON.stringify({ context }) }] } },
        ...messages.map(({ id, role, current, text, turn }) => ({
          id, role, createdAt: new Date(),
          content: { format: 2 as const, parts: [{ type: 'text' as const, text: JSON.stringify({ id, current, text, turn }) }] },
        })),
      ],
      extract: [new Extractor({ name: 'memory-plan', instructions, metadataKeyPath: false })],
    })
    signal.throwIfAborted()
    const plan = result.extracted['memory-plan']
    if (result.extractionFailures?.length) throw new Error('记忆提取失败')
    // An inline extractor is optional when the observer has no matching information.
    if (plan === undefined && result.summary.trim()) return { read: [], edits: [] }
    if (typeof plan !== 'string') throw new Error('没有可用的记忆观察结果')
    return JSON.parse(plan)
  }
}
