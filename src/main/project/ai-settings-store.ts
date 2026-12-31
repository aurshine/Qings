import { DEFAULT_MEMORY_SCHEDULE, type AISettingsState } from '../../shared/ai-settings'
import { CHATGPT_PROVIDER_ID } from '../../shared/chatgpt'
import { isModelIdList, readLLMDocument, updateLLMDocument } from './llm-config-store'

export function readAISettings(root: string): AISettingsState {
  const { llm, settings, chatgpt } = readLLMDocument(root)
  const selectedModels = Object.fromEntries(llm.map(entry => [entry.provider, entry.models]))
  if (chatgpt?.selectedModels) selectedModels[CHATGPT_PROVIDER_ID] = chatgpt.selectedModels
  return { selectedModels, ...settingsFields(settings) }
}

function settingsFields(settings?: Omit<AISettingsState, 'selectedModels'>) {
  return {
    backgroundMemory: settings?.backgroundMemory ?? false,
    memorySchedule: settings?.memorySchedule ?? DEFAULT_MEMORY_SCHEDULE,
    auxiliaryTasks: settings?.auxiliaryTasks ?? {},
    auxiliaryModels: settings?.auxiliaryModels ?? [],
    defaultProvider: settings?.defaultProvider ?? 'openai',
    defaultModel: settings?.defaultModel ?? '',
    modelThinkingLevels: settings?.modelThinkingLevels ?? {},
  }
}

export function patchAISettings(root: string, state: AISettingsState): void {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('AI 配置无效')
  const { selectedModels, ...patch } = state
  if (selectedModels !== undefined && (!selectedModels || typeof selectedModels !== 'object' || Array.isArray(selectedModels)
    || Object.values(selectedModels).some(ids => !isModelIdList(ids)))) throw new Error('模型选择无效')

  updateLLMDocument(root, data => {
    const current = settingsFields(data.settings)
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(current, key) || value === undefined) throw new Error('AI 配置字段无效')
    }
    data.settings = { ...data.settings, ...patch }
    if (!selectedModels) return
    for (const entry of data.llm) {
      const ids = Object.hasOwn(selectedModels, entry.provider) ? selectedModels[entry.provider] : []
      entry.models = [...new Set(ids)]
    }
    data.chatgpt = {
      accounts: [],
      ...data.chatgpt,
      selectedModels: [...new Set(selectedModels[CHATGPT_PROVIDER_ID] ?? [])],
    }
  })
}
