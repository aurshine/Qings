import { getPromptLoader } from '../prompt-loader'
import { AIError, classifyError } from '../ai-error'
import { createAuxiliaryModelRouter } from '../models/auxiliary-model-router'
import { chatGPTStreamIntent } from '../models/chatgpt-provider'
import { TITLE_MAX_LENGTH } from '../../../shared/title-constants'
import { getSupportedThinkingLevels, type Model, type Api } from '@earendil-works/pi-ai'
import { stageUsage } from '../../../shared/token-usage'
import type { UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { logError, logInfo } from '../../desktop/debug-log'
import { CHAT_TITLE_MAX_INPUT_CHARACTERS, CHAT_TITLE_MAX_OUTPUT_TOKENS, CHAT_TITLE_TIMEOUT_MS } from './constants'

function normalizeGeneratedChatTitle(rawTitle: string): string {
  const firstLine = rawTitle
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean) ?? ''
  const cleaned = firstLine
    .replace(/^#{1,6}\s*/, '')
    .replace(/^(?:对话)?标题\s*[:：]\s*/i, '')
    .replace(/^[`'"“”‘’《》【】]+|[`'"“”‘’《》【】]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const characters = Array.from(cleaned)
  const title = characters.slice(0, TITLE_MAX_LENGTH).join('')
  // Avoid saving half an English word when applying the shared name limit.
  return /[a-z0-9]$/i.test(title) && /^[a-z0-9]$/i.test(characters[TITLE_MAX_LENGTH] ?? '')
    ? title.replace(/\s+\S*$/, '') : title
}

function isLocalCompletionModel(model: Model<Api>): boolean {
  if (model.api !== 'openai-completions') return false
  const hostname = new URL(model.baseUrl).hostname
  return hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
}

function titlePayload(payload: unknown, model: Model<Api>, disableLocalThinking: boolean): unknown {
  if (model.api !== 'openai-completions' || !payload || typeof payload !== 'object') return payload
  const body = { ...payload } as Record<string, unknown>
  // Enforce the task budget after Pi has merged model sampling defaults.
  const limitField = Object.hasOwn(body, 'max_tokens') ? 'max_tokens' : 'max_completion_tokens'
  delete body.max_tokens
  delete body.max_completion_tokens
  body[limitField] = CHAT_TITLE_MAX_OUTPUT_TOKENS
  // LocalAI, Ollama and llama.cpp accept this explicit per-request off switch.
  // Omitting reasoning is not equivalent: unregistered custom models default to false in Pi.
  if (disableLocalThinking && isLocalCompletionModel(model)) body.reasoning_effort = 'none'
  return body
}

export async function generateChatTitle(rootPath: string | null, params: ProjectModelRef & { userPrompt: string; timeout?: number },
  onUsage?: (usage: UsageReport, model: ProjectModelRef) => void) {
  const startedAt = Date.now()
  const timeout = typeof params.timeout === 'number' && Number.isFinite(params.timeout) && params.timeout > 0
    ? Math.min(params.timeout, CHAT_TITLE_TIMEOUT_MS) : CHAT_TITLE_TIMEOUT_MS
  const controller = new AbortController()
  let rejectTimeout: (error: Error) => void = () => {}
  const deadline = new Promise<never>((_resolve, reject) => { rejectTimeout = reject })
  const timer = setTimeout(() => {
    controller.abort()
    rejectTimeout(new Error('标题生成超时'))
  }, timeout)
  logInfo('agent.title.start', { model: params.model, provider: params.provider })
  try {
    const userPrompt = typeof params?.userPrompt === 'string' ? params.userPrompt.trim() : ''
    if (!userPrompt) throw new Error('用户提问不能为空')
    const title = await Promise.race([(async () => {
      const message = Array.from(userPrompt).slice(0, CHAT_TITLE_MAX_INPUT_CHARACTERS).join('')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const titlePrompt = await getPromptLoader().resolvePrompt('chat-title', { userPrompt: message })
      controller.signal.throwIfAborted()
      const router = createAuxiliaryModelRouter(rootPath, 'title', params, { timeout, max_tokens: CHAT_TITLE_MAX_OUTPUT_TOKENS })
      return router.run(async (config, signal, timeoutMs) => {
        const levels = getSupportedThinkingLevels(config.model)
        const effort = config.reasoningEffort
        const automatic = levels.includes('off') ? undefined : levels.includes('minimal') ? 'minimal' : levels.includes('low') ? 'low' : undefined
        const response = await config.runtime.completeSimple(config.model, {
          messages: [{ role: 'user', timestamp: Date.now(), content: titlePrompt }],
        }, { ...config.options, maxTokens: CHAT_TITLE_MAX_OUTPUT_TOKENS, timeoutMs, maxRetries: 0,
          signal, onPayload: (payload, model) => titlePayload(payload, model, !effort),
          ...chatGPTStreamIntent(effort ?? 'off'),
          reasoning: effort === 'off' ? undefined : effort ?? automatic })
        const identity = { provider: config.model.provider, model: config.model.id }
        onUsage?.(stageUsage(response.usage, 'title'), identity)
        signal?.throwIfAborted()
        if (response.stopReason !== 'stop') throw new Error(response.errorMessage ?? `标题生成未完成（stopReason: ${response.stopReason}, outputTokens: ${response.usage.output}）`)
        const title = normalizeGeneratedChatTitle(response.content.filter(block => block.type === 'text').map(block => block.text).join(''))
        if (!title) throw new Error(`模型未生成有效的对话标题（stopReason: ${response.stopReason}, outputTokens: ${response.usage.output}）`)
        logInfo('agent.title.end', { ...identity, durationMs: Date.now() - startedAt, outputTokens: response.usage.output })
        return title
      }, controller.signal)
    })(), deadline])
    return { success: true, title } as const
  } catch (err) {
    logError('agent.title', err, { provider: params.provider, model: params.model })
    const aiError = err instanceof AIError ? err : classifyError(err)
    return { success: false, error: { type: aiError.type, message: '标题生成失败，请查看日志' } } as const
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
