import type { ProjectModelRef, ReasoningEffort, ReasoningSetting } from './model-catalog'

export const AUXILIARY_TASKS = ['title', 'memory', 'subagent'] as const
export type AuxiliaryTask = typeof AUXILIARY_TASKS[number]
export interface AuxiliaryModel extends ProjectModelRef { effort?: ReasoningSetting }
export const MEMORY_PRESETS = {
  low: { minutes: 15, turns: 24, characters: 24000 },
  standard: { minutes: 5, turns: 12, characters: 12000 },
  high: { minutes: 2, turns: 6, characters: 6000 },
}
export type MemorySchedule = { frequency: keyof typeof MEMORY_PRESETS }
export const DEFAULT_MEMORY_SCHEDULE: MemorySchedule = { frequency: 'standard' }

export function auxiliaryEffort(effort: ReasoningSetting | undefined, levels: readonly ReasoningEffort[]): ReasoningSetting {
  return effort && effort !== 'auto' && levels.includes(effort) ? effort : 'auto'
}

export function auxiliaryList(settings: AISettingsState, task: AuxiliaryTask) {
  const config = settings.auxiliaryTasks?.[task]
  return config?.independent ? config.models : settings.auxiliaryModels ?? []
}

/** Serializable project Pi model and thinking settings. */
export interface AISettingsState {
  selectedModels?: Record<string, string[]>
  backgroundMemory?: boolean
  auxiliaryModels?: AuxiliaryModel[]
  auxiliaryTasks?: Partial<Record<AuxiliaryTask, { independent: boolean; models: AuxiliaryModel[] }>>
  memorySchedule?: MemorySchedule
  defaultProvider?: string
  defaultModel?: string
  modelThinkingLevels?: Record<string, ReasoningEffort>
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
