export const REASONING_EFFORTS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningEffort = typeof REASONING_EFFORTS[number]
export type ReasoningSetting = 'auto' | ReasoningEffort
export interface ProjectModelRef {
  provider: string
  model: string
}
// Explicit GUI choices only. Pi's runtime supports its complete Api type.
export const GUI_MODEL_APIS = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
export const REASONING_EFFORT_LABELS: Record<ReasoningSetting, string> = {
  auto: '自动', off: '关闭', minimal: '最少', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高',
}
interface ProviderModelView {
  id: string
  name: string
  api: string
  baseUrl: string
  contextWindow: number
  thinkingLevels: ReasoningEffort[]
  isCustom: boolean
}
export interface ProviderView {
  id: string
  name: string
  baseUrl?: string
  api?: string
  isCustom: boolean
  selectedModels?: string[]
  configured: boolean
  error?: string
  authorizationRequired?: boolean
  lastRefreshedAt?: number
  models: ProviderModelView[]
}
