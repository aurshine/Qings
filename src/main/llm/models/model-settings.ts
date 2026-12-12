import { setApiKey } from '../../desktop/secretStore'
import { readModelConfig } from '../../project/model-config-store'
import { CHATGPT_PROVIDER_ID } from '../../../shared/chatgpt'
import type { ProviderView } from '../../../shared/model-catalog'
import type { ProviderConfiguration } from '../../../shared/model-configuration'
import { createProjectModelRuntime, getModelCatalog, readLocalModelCatalog } from './project-model-runtime'

export { deleteApiKey, getApiKey, hasApiKey } from '../../desktop/secretStore'
export { readAISettings, saveAISettings } from '../../project/ai-settings-store'
export { updateModelConfig } from '../../project/model-config-store'

export async function readProjectModelCatalog(root: string, mode: 'local' | 'automatic' | 'refresh'): Promise<ProviderView[]> {
  if (mode === 'local') return readLocalModelCatalog(root)
  if (mode === 'refresh' || mode === 'automatic') return getModelCatalog(root, mode)
  throw new Error('无效的模型目录读取模式')
}

export async function readProviderModelConfig(root: string, endpoint: string): Promise<ProviderConfiguration | null> {
  return (await readModelConfig(root))[endpoint] ?? null
}

export async function saveProviderApiKey(root: string | null, endpoint: string, key: string): Promise<{ ok: boolean; encrypted: boolean; error?: string }> {
  if (endpoint === CHATGPT_PROVIDER_ID) throw new Error('ChatGPT 需要通过账号登录授权')
  if (!root) return { ok: false, encrypted: false, error: '请先打开项目' }
  const { runtime } = await createProjectModelRuntime(root)
  const url = runtime.getProvider(endpoint)?.baseUrl ?? runtime.getModels(endpoint)[0]?.baseUrl
  return setApiKey(endpoint, key, root, url)
}
