import type { ProjectModelRef, ReasoningEffort, ReasoningSetting } from './model-catalog'

/** Serializable project Pi model and thinking settings. */
export interface AISettingsState {
  selectedModels?: Record<string, string[]>
  backgroundMemory?: boolean
  auxiliaryModels?: ProjectModelRef[]
  defaultProvider?: string
  defaultModel?: string
  defaultThinkingLevel?: ReasoningEffort
  modelThinkingLevels?: Record<string, ReasoningEffort>
}
export function pickAISettings(settings: AISettingsState): AISettingsState {
  const { defaultProvider, defaultModel, defaultThinkingLevel, modelThinkingLevels, selectedModels, auxiliaryModels, backgroundMemory } = settings
  return Object.fromEntries(Object.entries({ defaultProvider, defaultModel, defaultThinkingLevel, modelThinkingLevels, selectedModels, auxiliaryModels, backgroundMemory }).filter(([, value]) => value !== undefined))
}
export function getModelReasoningSetting(settings: AISettingsState, provider: string, model: string, supportedLevels?: readonly ReasoningEffort[]): ReasoningSetting {
  const level = settings.modelThinkingLevels?.[`${provider}/${model}`]
  return level && (!supportedLevels || supportedLevels.includes(level)) ? level : 'auto'
}
export function withModelReasoningSetting(settings: AISettingsState, provider: string, model: string, setting: ReasoningSetting): AISettingsState['modelThinkingLevels'] {
  const levels = { ...settings.modelThinkingLevels }
  if (setting === 'auto') delete levels[`${provider}/${model}`]
  else levels[`${provider}/${model}`] = setting
  return levels
}
