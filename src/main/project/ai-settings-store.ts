import { DEFAULT_MEMORY_SCHEDULE, type AISettingsState } from '../../shared/ai-settings'
import { CHATGPT_PROVIDER_ID } from '../../shared/chatgpt'
import { isModelIdList, readLLMDocument, updateLLMDocument } from './llm-config-store'

export function readAISettings(root: string): AISettingsState {
  const { llm, settings, chatgpt } = readLLMDocument(root)
  const selectedModels = Object.fromEntries(llm.map(entry => [entry.provider, entry.models]))
  if (chatgpt?.selectedModels) selectedModels[CHATGPT_PROVIDER_ID] = chatgpt.selectedModels
  return {
    selectedModels,
    backgroundMemory: settings?.backgroundMemory ?? false,
    memorySchedule: settings?.memorySchedule ?? DEFAULT_MEMORY_SCHEDULE,
    auxiliaryTasks: settings?.auxiliaryTasks ?? {},
    auxiliaryModels: settings?.auxiliaryModels ?? [],
    defaultProvider: settings?.defaultProvider ?? 'openai',
    defaultModel: settings?.defaultModel ?? '',
    defaultThinkingLevel: settings?.defaultThinkingLevel,
    modelThinkingLevels: settings?.modelThinkingLevels ?? {},
  }
}

export function saveAISettings(root: string, state: AISettingsState): void {
  if (!state || typeof state.defaultProvider !== 'string' || typeof state.defaultModel !== 'string') throw new Error('AI 配置缺少模型设置')
  const { defaultProvider, defaultModel, defaultThinkingLevel, modelThinkingLevels, selectedModels = {} } = state
  if (!selectedModels || typeof selectedModels !== 'object' || Array.isArray(selectedModels)
    || Object.values(selectedModels).some(ids => !isModelIdList(ids))) throw new Error('模型选择无效')

  updateLLMDocument(root, data => {
    for (const entry of data.llm) {
      const ids = Object.hasOwn(selectedModels, entry.provider) ? selectedModels[entry.provider] : []
      entry.models = [...new Set(ids)]
    }
    data.settings = {
      defaultProvider,
      defaultModel,
      defaultThinkingLevel: defaultThinkingLevel === undefined ? data.settings?.defaultThinkingLevel : defaultThinkingLevel,
      modelThinkingLevels,
      backgroundMemory: state.backgroundMemory === undefined ? data.settings?.backgroundMemory : state.backgroundMemory,
      memorySchedule: state.memorySchedule === undefined ? data.settings?.memorySchedule : state.memorySchedule,
      auxiliaryTasks: state.auxiliaryTasks === undefined ? data.settings?.auxiliaryTasks : state.auxiliaryTasks,
      auxiliaryModels: state.auxiliaryModels === undefined ? data.settings?.auxiliaryModels : state.auxiliaryModels,
    }
    data.chatgpt = {
      accounts: [],
      ...data.chatgpt,
      selectedModels: [...new Set(selectedModels[CHATGPT_PROVIDER_ID] ?? [])],
    }
  })
}
