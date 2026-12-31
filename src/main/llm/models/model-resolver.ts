import { modelFetch } from './model-retry'
import { getApiKey } from '../../desktop/secretStore'
import { readAISettings } from '../../project/ai-settings-store'
import { validateModelUrl } from '../../project/model-config-store'
import { createProjectModelRuntime, getProjectModelCapabilities } from './project-model-runtime'
import { AIError, AIErrorType } from '../ai-error'
import type { ReasoningSetting } from '../../../shared/model-catalog'
import type { AiChatParams } from '../../../shared/ai-contracts'
import { CHATGPT_PROVIDER_ID } from '../../../shared/chatgpt'
import { auxiliaryEffort, getModelReasoningSetting } from '../../../shared/ai-settings'
import { chatGPTStreamIntent } from './chatgpt-provider'
import { createPromptTokenCounter } from './prompt-token-counter'

/** Trusted boundary: renderer supplies identity only; Pi owns models and transport. */
export async function resolveClientConfig(root: string | null, params: Pick<AiChatParams, 'provider' | 'model' | 'reasoning_effort' | 'timeout' | 'max_tokens'>, requestedEffort?: ReasoningSetting) {
  if (!root) throw new AIError(AIErrorType.INVALID_REQUEST, '请先打开项目')
  const { runtime, providers } = await createProjectModelRuntime(root)
  const model = runtime.getModel(params.provider, params.model)
  if (!model) throw new AIError(AIErrorType.INVALID_REQUEST, '模型未在当前项目的 Pi 目录中注册')
  validateModelUrl(model.baseUrl)
  let countPromptTokens: ReturnType<typeof createPromptTokenCounter>
  if (model.provider !== CHATGPT_PROVIDER_ID) {
    const key = getApiKey(model.provider, root).key
    if (!key) throw new AIError(AIErrorType.AUTH, `未配置 API Key (${model.provider})，请在设置中配置`)
    await runtime.setRuntimeApiKey(model.provider, key)
    countPromptTokens = createPromptTokenCounter(model, key)
  }
  const { thinkingLevels: supportedLevels } = getProjectModelCapabilities(model, providers[model.provider])
  const setting = requestedEffort === undefined
    ? params.reasoning_effort ?? getModelReasoningSetting(readAISettings(root), model.provider, model.id, supportedLevels)
    : auxiliaryEffort(requestedEffort, supportedLevels)
  const reasoning = setting === 'auto' ? undefined : setting
  if (reasoning && !supportedLevels.includes(reasoning)) throw new AIError(AIErrorType.INVALID_REQUEST, '此模型不支持选择的思考强度')
  // Pi's Google adapters reject custom fetch implementations.
  const fetch = model.api === 'google-generative-ai' || model.api === 'google-vertex' ? undefined : modelFetch(root, model.provider)
  return { runtime, model, options: { fetch, timeoutMs: params.timeout, maxTokens: params.max_tokens, reasoning: reasoning === 'off' ? undefined : reasoning,
    ...chatGPTStreamIntent(reasoning), env: {} }, reasoningEffort: reasoning, countPromptTokens }
}
export type ProjectModel = Awaited<ReturnType<typeof resolveClientConfig>>
