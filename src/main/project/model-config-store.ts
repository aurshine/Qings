import fs from 'node:fs'
import { Compile } from 'typebox/compile'
import { getConfiguredThinkingLevels, type ModelConfiguration, type ProviderConfiguration } from '../../shared/model-configuration'
import { REASONING_EFFORTS } from '../../shared/model-catalog'
import { writeBinaryFileAtomic } from '../desktop/atomic-write'
import { CHATGPT_PROVIDER_ID } from '../../shared/chatgpt'

import { piConfigPath, readLLMDocument, updateLLMDocument, validateModelUrl } from './llm-config-store'
export { validateModelUrl } from './llm-config-store'

function validate(value: unknown): void {
  if (!value || typeof value !== 'object') return
  for (const [key, entry] of Object.entries(value)) {
    if (['apiKey', 'auth', 'headers'].includes(key)) throw new Error('模型配置不能包含凭据或请求头；请通过密钥设置保存')
    if (key === 'baseUrl') { if (typeof entry !== 'string') throw new Error('请求地址无效'); validateModelUrl(entry) }
    validate(entry)
  }
}
// Pi keeps the models schema in its internal ModelConfig module.
const nativeConfig = () => import(new URL('./core/model-config.js', import.meta.resolve('@earendil-works/pi-coding-agent')).href) as Promise<typeof import('../../../node_modules/@earendil-works/pi-coding-agent/dist/core/model-config')>
let validator: Promise<(providers: Record<string, ProviderConfiguration>) => void> | undefined

function modelConfigValidator() {
  return validator ??= nativeConfig().then(({ ModelsConfigSchema }) => {
    const schema = Compile(ModelsConfigSchema)
    return providers => {
      for (const provider of Object.keys(providers)) validateProviderId(provider)
      for (const provider of Object.values(providers)) validate(provider)
      if (!schema.Check({ providers })) throw new Error('模型配置不符合 Pi 格式，请检查 .Qings/.llm.yaml 的 providers 字段')
    }
  })
}

function validateProviderId(provider: string): void {
  if (provider === CHATGPT_PROVIDER_ID) throw new Error('ChatGPT 提供商由账号授权管理，不能自定义配置')
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(provider) || ['__proto__', 'constructor', 'prototype'].includes(provider)) throw new Error('Provider ID 无效（使用小写字母、数字、点、横线或下划线）')
}

export async function readModelConfig(root: string): Promise<Record<string, ProviderConfiguration>> {
  const check = await modelConfigValidator()
  const providers = readLLMDocument(root).providers ?? {}
  check(providers)
  return providers
}

export async function updateModelConfig(root: string, provider: string, config: ProviderConfiguration | null): Promise<void> {
  validateProviderId(provider)
  const check = await modelConfigValidator()
  updateLLMDocument(root, data => {
    const providers = data.providers ??= {}
    if (config === null) delete providers[provider]
    else providers[provider] = config
    check(providers)
  })
}

function preparePiModel(model: ModelConfiguration): ModelConfiguration {
  const enabled = getConfiguredThinkingLevels(model.thinkingLevelMap)
  // Pi treats omitted levels as available. Complete the map before loading the model.
  const thinkingLevelMap = Object.fromEntries(REASONING_EFFORTS.map(level => [level,
    enabled.includes(level) ? model.thinkingLevelMap?.[level]?.trim() || level : null,
  ]))
  return { ...model, reasoning: enabled.length > 0, thinkingLevelMap }
}

/** Pi loads model definitions from a path, including during catalog refresh. */
export async function preparePiModelConfig(root: string): Promise<{ file: string; providers: Record<string, ProviderConfiguration> }> {
  const providers = await readModelConfig(root)
  const file = piConfigPath(root, 'models-runtime.json')
  const piProviders = Object.fromEntries(Object.entries(providers).map(([id, provider]) => [
    id, provider.models?.length ? { ...provider, models: provider.models.map(preparePiModel) } : provider,
  ]))
  const content = JSON.stringify({ providers: piProviders })
  if (!fs.existsSync(file) || fs.statSync(file).size !== Buffer.byteLength(content) || fs.readFileSync(file, 'utf8') !== content) {
    await writeBinaryFileAtomic(file, Buffer.from(content))
  }
  return { file, providers }
}
