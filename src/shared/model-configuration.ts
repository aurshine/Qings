import { REASONING_EFFORTS, type ReasoningEffort } from './model-catalog'

export interface ModelConfiguration {
  id: string
  api?: string
  baseUrl?: string
  contextWindow?: number
  maxTokens?: number
  reasoning?: boolean
  thinkingLevelMap?: Partial<Record<ReasoningEffort, string | null>>
  [option: string]: unknown
}

/** A string entry opts into the level. An empty string uses the level's request value. */
export function getConfiguredThinkingLevels(map: ModelConfiguration['thinkingLevelMap']): ReasoningEffort[] {
  return REASONING_EFFORTS.filter(level => typeof map?.[level] === 'string')
}

/** Options beyond the settings form's fields are preserved and validated by the model adapter. */
export interface ProviderConfiguration {
  api?: string
  baseUrl?: string
  models?: ModelConfiguration[]
  [option: string]: unknown
}
