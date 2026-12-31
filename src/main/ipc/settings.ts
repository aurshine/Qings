import { handleTrustedIpc } from '../desktop/window'
import { getTokenUsageRecords } from '../project/token-usage-store'
import { requireOpenedProjectPath } from '../desktop/project-context'
import { readProjectUIState, patchProjectEditorViewState, patchProjectUIState } from '../project/project-ui-state-store'
import type { PersistedEditorViewState, ProjectUIState } from '../../shared/project-ui-state'
import { deleteApiKey, getApiKey, readAISettings, readProjectModelCatalog, readProviderModelConfig, saveAISettings, saveProviderApiKey, updateModelConfig } from '../llm/models/model-settings'
import { cancelBackgroundMemory, getMemoryStatus, learnNow, updateMemorySchedule } from '../llm/conversation'
import { shell } from 'electron'
import { getChatGPTState, signInChatGPT, cancelChatGPTSignIn, selectChatGPTAccount, signOutChatGPT } from '../llm/models/chatgpt-auth'

export function registerSettingsHandlers(): void {
  handleTrustedIpc('settings:chatGPTState', (_event, root: string) => getChatGPTState(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:chatGPTSignIn', async (event, root: string, accountId?: string) => {
    if (accountId !== undefined && typeof accountId !== 'string') throw new Error('ChatGPT 账号标识无效')
    const project = requireOpenedProjectPath(root)
    const cancel = () => cancelChatGPTSignIn(project)
    event.sender.once('destroyed', cancel)
    try { return await signInChatGPT(project, accountId, url => shell.openExternal(url)) }
    finally { event.sender.removeListener('destroyed', cancel) }
  })
  handleTrustedIpc('settings:chatGPTCancel', (_event, root: string) => cancelChatGPTSignIn(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:chatGPTSelect', (_event, root: string, id: string) => selectChatGPTAccount(requireOpenedProjectPath(root), id))
  handleTrustedIpc('settings:chatGPTSignOut', (_event, root: string, id: string) => signOutChatGPT(requireOpenedProjectPath(root), id))
  handleTrustedIpc('settings:chatGPTUsage', (_event, root: string) => { requireOpenedProjectPath(root); return shell.openExternal('https://chatgpt.com/settings/usage') })
  handleTrustedIpc('settings:getTokenUsage', (_event, root: string) => getTokenUsageRecords(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:getMemoryStatus', (_event, root: string) => getMemoryStatus(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:learnNow', (_event, root: string) => learnNow(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:getAISettings', (_event, root: string) => readAISettings(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:getModelCatalog', (_event, root: string, mode: 'local' | 'automatic' | 'refresh') => readProjectModelCatalog(requireOpenedProjectPath(root), mode))
  handleTrustedIpc('settings:getModelConfig', (_event, root: string, provider: string) => readProviderModelConfig(requireOpenedProjectPath(root), provider))
  handleTrustedIpc('settings:updateModelConfig', (_event, root: string, provider: string, config) => updateModelConfig(requireOpenedProjectPath(root), provider, config))
  handleTrustedIpc('settings:saveAISettings', async (_event, root: string, settings) => {
    const project = requireOpenedProjectPath(root)
    saveAISettings(project, settings)
    if (settings.backgroundMemory === false) await cancelBackgroundMemory(project, true)
    else if (settings.memorySchedule) updateMemorySchedule(project, settings.memorySchedule)
  })
  handleTrustedIpc('settings:getProjectUIState', (_event, root: string) => readProjectUIState(requireOpenedProjectPath(root)))
  handleTrustedIpc('settings:patchProjectUIState', (_event, root: string, patch: ProjectUIState) => patchProjectUIState(requireOpenedProjectPath(root), patch))
  handleTrustedIpc('settings:patchProjectEditorViewState', (_event, root: string, address: string, viewState: PersistedEditorViewState | null) => patchProjectEditorViewState(requireOpenedProjectPath(root), address, viewState))
  handleTrustedIpc('settings:getApiKey', async (_event, root: string | null, endpoint: string) => {
    return root ? getApiKey(endpoint, requireOpenedProjectPath(root)) : { key: '', encrypted: false };
  });

  handleTrustedIpc('settings:setApiKey', (_event, root: string | null, endpoint: string, key: string) =>
    saveProviderApiKey(root ? requireOpenedProjectPath(root) : null, endpoint, key));

  handleTrustedIpc('settings:deleteApiKey', async (_event, root: string | null, endpoint: string) => {
    return root ? deleteApiKey(endpoint, requireOpenedProjectPath(root)) : false;
  });
}
