import { ModelRuntime } from '@earendil-works/pi-coding-agent'
import { InMemoryCredentialStore, getSupportedThinkingLevels, type Api, type Model } from '@earendil-works/pi-ai'
import { llmConfigPath, piConfigPath, readLLMConfig } from '../../project/llm-config-store'
import { preparePiModelConfig } from '../../project/model-config-store'
import { getApiKey } from '../../desktop/secretStore'
import { logWarn, withProjectLogContext } from '../../desktop/debug-log'
import type { ProviderView } from '../../../shared/model-catalog'
import { CHATGPT_PROVIDER_ID } from '../../../shared/chatgpt'
import { getChatGPTConnection, canDiscoverChatGPTModels, discoverChatGPTModels, discoveryStatus } from './chatgpt-auth'
import { registerChatGPTProvider } from './chatgpt-provider'
import type { ProviderConfiguration } from '../../../shared/model-configuration'

const MODEL_CATALOG_REFRESH_TIMEOUT_MS = 5_000
const catalogReads = new Map<string, Promise<ProviderView[]>>()

export function getProjectModelCapabilities(model: Model<Api>, provider?: ProviderConfiguration) {
  const isCustom = provider?.models?.some(item => item.id === model.id) ?? false
  // Pi includes off by default for models without reasoning. Custom models opt into it explicitly.
  const thinkingLevels = isCustom && !model.reasoning ? [] : getSupportedThinkingLevels(model)
  return { isCustom, thinkingLevels }
}

/** Each snapshot is bound to one explicit project; never uses auth.json or global credentials. */
export async function createProjectModelRuntime(root: string) {
  const { runtime, providers } = await restoreModelRuntime(root)
  applyLLMConfig(runtime, root, providers)
  registerChatGPTProvider(runtime, root)
  return { runtime, providers }
}

async function restoreModelRuntime(root: string) {
  const { file, providers } = await preparePiModelConfig(root)
  // Restore Pi's persisted catalog for every request, without waiting for the network.
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: file,
    modelsStorePath: piConfigPath(root, 'models-store.json'), allowModelNetwork: false })
  if (runtime.getError()) throw new Error(runtime.getError())
  return { runtime, providers }
}
function applyLLMConfig(runtime: ModelRuntime, root: string, definitions: Record<string, ProviderConfiguration>): void {
  for (const entry of readLLMConfig(root)) {
    // Recompose from Pi's latest baseline before applying the project address.
    runtime.unregisterProvider(entry.provider)
    if (!runtime.getProvider(entry.provider)) continue
    runtime.registerProvider(entry.provider, { baseUrl: entry.url, models: runtime.getModels(entry.provider).map(model => ({
      ...model, baseUrl: definitions[entry.provider]?.models?.find(item => item.id === model.id)?.baseUrl ?? entry.url,
    })) })
  }
}
export async function readLocalModelCatalog(root: string): Promise<ProviderView[]> {
  const { runtime, providers } = await restoreModelRuntime(root)
  return projectCatalogView(runtime, root, providers)
}

export async function getModelCatalog(root: string, mode: 'automatic' | 'refresh' = 'refresh'): Promise<ProviderView[]> {
  const connection = getChatGPTConnection(root)
  // Switching accounts must not reuse an in-flight discovery for the previous registration.
  const key = `${llmConfigPath(root)}:${connection.accountId ?? ''}:${connection.sharing}`
  const accountId = connection.sharing ? connection.accountId : undefined
  // A manual refresh may join a real discovery, never a cache-only read during cooldown.
  const skip = accountId && mode === 'automatic' && !canDiscoverChatGPTModels(root, accountId)
  const identity = skip ? `${key}:cached` : key
  const pending = catalogReads.get(key) ?? catalogReads.get(identity)
  if (pending) return pending
  const current = loadModelCatalog(root, skip ? undefined : accountId, mode === 'automatic')
  catalogReads.set(identity, current)
  try { return await current } finally { if (catalogReads.get(identity) === current) catalogReads.delete(identity) }
}
async function loadModelCatalog(root: string, accountId: string | undefined, automatic: boolean): Promise<ProviderView[]> {
  const { runtime } = await restoreModelRuntime(root)
  const configuredProviders: string[] = []
  for (const provider of runtime.getProviders()) {
    if (provider.id === CHATGPT_PROVIDER_ID) continue
    const key = getApiKey(provider.id, root).key
    if (!key) continue
    await runtime.setRuntimeApiKey(provider.id, key)
    configuredProviders.push(provider.id)
  }
  // Pi owns freshness, ETags, persistence and fallback; only this catalog read may go online.
  const result = await runtime.refresh({ providers: configuredProviders, allowNetwork: process.env.PI_OFFLINE === undefined,
    signal: AbortSignal.timeout(MODEL_CATALOG_REFRESH_TIMEOUT_MS) })
  if (result.aborted || result.errors.size) withProjectLogContext(root, () => {
    logWarn('models.catalog.refresh', { aborted: result.aborted, providers: [...result.errors.keys()] })
  })
  if (accountId) {
    try { await discoverChatGPTModels(root, accountId) } catch {
      withProjectLogContext(root, () => logWarn('models.chatgpt.refresh', { automatic }))
    }
  }
  // A settings save can overlap either network request; publish the latest local configuration.
  const { providers } = await preparePiModelConfig(root)
  await runtime.refresh({ allowNetwork: false })
  return projectCatalogView(runtime, root, providers)
}

function projectCatalogView(runtime: ModelRuntime, root: string, config: Record<string, ProviderConfiguration>): ProviderView[] {
  const unknownWindows = registerChatGPTProvider(runtime, root)
  if (runtime.getError()) throw new Error(runtime.getError())
  applyLLMConfig(runtime, root, config)
  const selected = new Map(readLLMConfig(root).map(entry => [entry.provider, entry.models]))
  const chatGPT = getChatGPTConnection(root)
  const status = discoveryStatus(root, chatGPT.accountId)
  return runtime.getProviders().map(provider => ({
    id: provider.id, name: provider.name,
    ...(provider.id !== CHATGPT_PROVIDER_ID ? { selectedModels: selected.get(provider.id) ?? [] } : {}),
    baseUrl: provider.baseUrl, api: config[provider.id]?.api, isCustom: Object.hasOwn(config, provider.id),
    configured: provider.id === CHATGPT_PROVIDER_ID ? chatGPT.sharing : !!getApiKey(provider.id, root).key,
    ...(provider.id === CHATGPT_PROVIDER_ID ? { ...status, error: chatGPT.error ?? status.error } : {}),
    models: runtime.getModels(provider.id).map(model => {
      return { id: model.id, name: model.name, api: model.api, baseUrl: model.baseUrl,
        contextWindow: provider.id === CHATGPT_PROVIDER_ID && unknownWindows.has(model.id) ? 0 : model.contextWindow,
        ...getProjectModelCapabilities(model, config[provider.id]) }
    }),
  }))
}
