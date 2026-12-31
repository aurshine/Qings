import { createAssistantMessageEventStream, getSupportedThinkingLevels, type Model, type Api, type ProviderStreams, type AssistantMessage, type ImageContent, type ModelThinkingLevel } from '@earendil-works/pi-ai'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { resizeImage, type ModelRuntime } from '@earendil-works/pi-coding-agent'
import { CHATGPT_API_URL, CHATGPT_PROVIDER_ID } from '../../../shared/chatgpt'
import { getChatGPTConnection, getChatGPTAccess, trackChatGPTRequest } from './chatgpt-auth'
import { chatGPTThinkingLevelMap } from './chatgpt-reasoning'

const UNSUPPORTED_FIELDS = ['background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation', 'multi_agent',
  'prompt', 'prompt_cache_retention', 'prompt_cache_options', 'safety_identifier', 'temperature', 'top_logprobs', 'top_p', 'truncation', 'user', 'previous_response_id']

// Host-only scheduling intent; Pi's public options cannot express explicit off.
interface ChatGPTStreamIntent { chatGPTAutoReasoning?: boolean }
export function chatGPTStreamIntent(level?: ModelThinkingLevel): ChatGPTStreamIntent {
  return { chatGPTAutoReasoning: level === undefined }
}

/** Applied after caller hooks: every request, including compaction/title/tools, obeys SIWC. */
function chatGPTPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') throw new Error('ChatGPT 请求内容无效')
  const body = { ...payload } as Record<string, unknown>
  for (const key of UNSUPPORTED_FIELDS) delete body[key]
  body.store = false; body.stream = true
  if (!Array.isArray(body.input)) throw new Error('ChatGPT 请求必须包含完整的消息数组')
  const tools = body.tools
  if (Array.isArray(tools) && tools.length) {
    body.input = [{ type: 'additional_tools', role: 'developer', tools }, ...body.input]
    delete body.tools
  }
  return body
}

// Only optimize the wire copy. History and project assets retain the original.
const IMAGE_BASE64_BUDGET = 1_500_000
const wireImages = new WeakMap<ImageContent, ImageContent>()

async function wireImage(image: ImageContent): Promise<ImageContent> {
  if (image.mimeType !== 'image/png' || image.data.length <= IMAGE_BASE64_BUDGET) return image
  const cached = wireImages.get(image)
  if (cached) return cached

  const bytes = Buffer.from(image.data, 'base64')
  // PNG truecolor only. Palette, alpha, transparency keys and animations must survive.
  if (bytes[25] !== 2) return image
  for (let offset = 8; offset + 12 <= bytes.length; offset += 12 + bytes.readUInt32BE(offset)) {
    const chunk = bytes.toString('ascii', offset + 4, offset + 8)
    if (chunk === 'tRNS' || chunk === 'acTL') return image
    if (chunk === 'IDAT') break
  }
  const copy = await resizeImage(bytes, image.mimeType, { maxBytes: IMAGE_BASE64_BUDGET, jpegQuality: 90 })
  const result = copy && copy.width === copy.originalWidth && copy.height === copy.originalHeight && copy.data.length < image.data.length
    ? { ...image, mimeType: copy.mimeType, data: copy.data } : image
  wireImages.set(image, result)
  return result
}

export function registerChatGPTProvider(runtime: ModelRuntime, root: string) {
  const unknownWindows = new Set<string>()
  const { accountId, sharing, models: entries } = getChatGPTConnection(root)
  const models: Model<Api>[] = entries.map(entry => {
    const known = runtime.getModel('openai', entry.slug)
    const contextWindow = entry.contextWindow ?? known?.contextWindow
    if (contextWindow === undefined) unknownWindows.add(entry.slug)
    // Missing catalog metadata is not evidence of text-only input. Let the service
    // validate images; Pi otherwise silently replaces them with an omission notice.
    // Keep conservative scheduling budgets for unknown account-only models.
    return { id: entry.slug, name: entry.display_name, provider: CHATGPT_PROVIDER_ID, api: 'openai-responses', baseUrl: CHATGPT_API_URL,
      input: known?.input ?? ['text', 'image'], reasoning: true, contextWindow: contextWindow ?? 16_384,
      maxTokens: known?.maxTokens ?? 2_048, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      thinkingLevelMap: chatGPTThinkingLevelMap(entry.reasoningEfforts),
      compat: { ...known?.compat, supportsDeveloperRole: true, supportsMidConvoEffort: false, supportsToolSearch: false } }
  })
  const pi = openAIResponsesApi()
  const adapt = (simple: boolean): ProviderStreams['streamSimple'] => (model, context, options) => {
    const output = createAssistantMessageEventStream(), controller = new AbortController()
    const release = accountId ? trackChatGPTRequest(root, accountId, controller) : () => {}
    const signal = AbortSignal.any([controller.signal, options?.signal ?? new AbortController().signal])
    void (async () => {
      try {
        signal.throwIfAborted()
        if (!accountId) throw new Error('请先登录 ChatGPT')
        const access = await getChatGPTAccess(root, accountId)
        signal.throwIfAborted()
        // Pi's native OpenAI adapter owns Responses item IDs, encrypted reasoning and tool results.
        const transportModel = { ...model, provider: 'openai' }
        const messages = []
        for (const message of context.messages) {
          if (message.role === 'user' && Array.isArray(message.content)) {
            const content = []
            for (const part of message.content) {
              signal.throwIfAborted()
              content.push(part.type === 'image' ? await wireImage(part) : part)
            }
            messages.push({ ...message, content })
          } else {
            messages.push(message.role === 'assistant' && message.provider === CHATGPT_PROVIDER_ID ? { ...message, provider: 'openai' } : message)
          }
        }
        signal.throwIfAborted()
        const transportContext = { ...context, messages }
        let incomplete = false
        const stream = (simple ? pi.streamSimple : pi.stream)(transportModel, transportContext, { ...options, signal, apiKey: access,
          env: {}, onPayload: async (payload, requestModel) => {
            const body: Record<string, unknown> = { ...chatGPTPayload(await options?.onPayload?.(payload, requestModel) ?? payload) as Record<string, unknown>, model: model.id }
            // Pi maps an omitted effort to "none". Auto must use the service default,
            // while explicit off must remain distinguishable from auto.
            const effort = simple ? options?.reasoning : (options as { reasoningEffort?: string } | undefined)?.reasoningEffort
            if (getSupportedThinkingLevels(model).length) {
              if (!effort && ((options as ChatGPTStreamIntent | undefined)?.chatGPTAutoReasoning ?? true)) body.reasoning = { summary: 'auto' }
              body.include = [...new Set([...(Array.isArray(body.include) ? body.include : []), 'reasoning.encrypted_content'])]
            }
            return body
          },
          onProviderStreamEvent: async (event, requestModel) => {
            const type = (event as { type?: string }).type
            if (type === 'response.incomplete') incomplete = true
            await options?.onProviderStreamEvent?.(event, requestModel)
          } })
        for await (const event of stream) {
          if (event.type === 'done' && incomplete) output.push({ type: 'error', reason: 'error', error: { ...event.message, provider: CHATGPT_PROVIDER_ID, stopReason: 'error', errorMessage: 'ChatGPT 响应未完成，请重试' } })
          else if (event.type === 'done') output.push({ ...event, message: { ...event.message, provider: CHATGPT_PROVIDER_ID } })
          else if (event.type === 'error') output.push({ ...event, error: { ...event.error, provider: CHATGPT_PROVIDER_ID } })
          else output.push({ ...event, partial: { ...event.partial, provider: CHATGPT_PROVIDER_ID } })
        }
        output.end()
      } catch (error) {
        const message: AssistantMessage = { role: 'assistant', provider: CHATGPT_PROVIDER_ID, api: model.api, model: model.id, content: [], timestamp: Date.now(),
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: signal.aborted ? 'aborted' : 'error', errorMessage: error instanceof Error ? error.message : 'ChatGPT 请求失败' }
        output.push({ type: 'error', reason: message.stopReason as 'error' | 'aborted', error: message }); output.end()
      } finally { release() }
    })()
    return output
  }
  runtime.registerNativeProvider({ id: CHATGPT_PROVIDER_ID, name: 'ChatGPT 套餐', baseUrl: CHATGPT_API_URL, getModels: () => models,
    auth: { apiKey: { name: 'ChatGPT', resolve: async () => sharing ? { auth: { apiKey: 'chatgpt-session' } } : undefined } },
    stream: adapt(false) as ProviderStreams['stream'], streamSimple: adapt(true) })
  return unknownWindows
}
