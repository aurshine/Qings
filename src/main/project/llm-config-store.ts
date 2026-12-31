import fs from 'node:fs'
import path from 'node:path'
import { parseDocument, stringify } from 'yaml'
import { resolveProjectPath } from './project-path-guard'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { CHATGPT_PROVIDER_ID } from '../../shared/chatgpt'
import { AUXILIARY_TASKS, MEMORY_MAX, MEMORY_PRESETS, type AISettingsState } from '../../shared/ai-settings'
import type { ProviderConfiguration } from '../../shared/model-configuration'
import { REASONING_EFFORTS } from '../../shared/model-catalog'

interface LLMProviderConfig {
  provider: string
  API_KEY: string
  url: string
  models: string[]
}

interface LLMConfigDocument {
  llm: LLMProviderConfig[]
  providers?: Record<string, ProviderConfiguration>
  settings?: Omit<AISettingsState, 'selectedModels'>
  chatgpt?: { accounts: unknown[]; selectedModels?: string[] }
}

export function isModelIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && !!id.trim())
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validateAuxiliaryModels(value: unknown): void {
  if (value === undefined) return
  if (!Array.isArray(value)) throw new Error('辅助模型必须是列表')
  const references = new Set<string>()
  for (const entry of value) {
    if (!isMapping(entry) || Object.keys(entry).some(key => !['provider', 'model', 'effort'].includes(key)) || typeof entry.provider !== 'string' || !entry.provider.trim()
      || typeof entry.model !== 'string' || !entry.model.trim()) throw new Error('辅助模型必须包含服务商和模型 ID')
    if (entry.effort !== undefined && entry.effort !== 'auto' && !REASONING_EFFORTS.some(level => level === entry.effort)) throw new Error('辅助模型思考强度无效')
    const key = JSON.stringify([entry.provider, entry.model])
    if (references.has(key)) throw new Error('辅助模型不能重复')
    references.add(key)
  }
}

function validateSettings(settings: unknown): void {
  if (settings === undefined) return
  if (!isMapping(settings) || (settings.defaultProvider !== undefined && typeof settings.defaultProvider !== 'string')
    || (settings.defaultModel !== undefined && typeof settings.defaultModel !== 'string')) throw new Error('默认模型配置无效')
  if (settings.defaultThinkingLevel !== undefined && !REASONING_EFFORTS.some(level => level === settings.defaultThinkingLevel)) throw new Error('思考强度无效')
  const levels = settings.modelThinkingLevels
  if (levels !== undefined && (!isMapping(levels) || Object.entries(levels).some(([key, level]) =>
    key.indexOf('/') <= 0 || !REASONING_EFFORTS.some(effort => effort === level)))) throw new Error('模型思考强度无效')
  if (settings.backgroundMemory !== undefined && typeof settings.backgroundMemory !== 'boolean') throw new Error('后台记忆开关无效')
  validateAuxiliaryModels(settings.auxiliaryModels)
  if (settings.auxiliaryTasks !== undefined) {
    if (!isMapping(settings.auxiliaryTasks)) throw new Error('辅助任务配置无效')
    for (const [task, config] of Object.entries(settings.auxiliaryTasks)) {
      if (!AUXILIARY_TASKS.some(name => name === task) || !isMapping(config) || Object.keys(config).length !== 2
        || typeof config.independent !== 'boolean' || !Array.isArray(config.models)) throw new Error('辅助任务配置无效')
      validateAuxiliaryModels(config.models)
    }
  }
  const schedule = settings.memorySchedule
  if (schedule !== undefined) {
    if (!isMapping(schedule) || Object.keys(schedule).length !== 3 || typeof schedule.onSessionChange !== 'boolean'
      || typeof schedule.frequency !== 'string' || !(schedule.frequency === 'custom' || Object.hasOwn(MEMORY_PRESETS, schedule.frequency))
      || !isMapping(schedule.custom) || Object.keys(schedule.custom).length !== 3) throw new Error('学习频率无效')
    for (const [key, max] of Object.entries(MEMORY_MAX)) {
      const value = schedule.custom[key]
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) throw new Error('自定义学习频率无效')
    }
  }
}

function validateChatGPT(value: unknown): void {
  if (value === undefined) return
  const state = value as { accounts?: Record<string, unknown>[]; activeAccountId?: unknown; selectedModels?: unknown }
  if (!state || !Array.isArray(state.accounts) || (state.activeAccountId !== undefined && typeof state.activeAccountId !== 'string')) throw new Error('ChatGPT 配置无效')
  if (state.selectedModels !== undefined && !isModelIdList(state.selectedModels)) throw new Error('ChatGPT 模型选择无效')
  const ids = new Set<string>()
  for (const account of state.accounts) {
    if (!account || ['id', 'label', 'clientId'].some(key => typeof account[key] !== 'string' || !account[key]) || ids.has(account.id as string)) throw new Error('ChatGPT 账号配置无效')
    ids.add(account.id as string)
    for (const key of ['subject', 'email']) if (account[key] !== undefined && typeof account[key] !== 'string') throw new Error('ChatGPT 账号配置无效')
    if (account.planNoticeShown !== undefined && typeof account.planNoticeShown !== 'boolean') throw new Error('ChatGPT 账号配置无效')
    if (account.tokens !== undefined) {
      const tokens = account.tokens as Record<string, unknown>
      if (!tokens || typeof tokens.access !== 'string' || !tokens.access || typeof tokens.expires !== 'number' || !Number.isFinite(tokens.expires)
        || !Array.isArray(tokens.scopes) || tokens.scopes.some(scope => typeof scope !== 'string')) throw new Error('ChatGPT 令牌配置无效')
      for (const key of ['refresh', 'idToken']) if (tokens[key] !== undefined && typeof tokens[key] !== 'string') throw new Error('ChatGPT 令牌配置无效')
    }
    if (account.models !== undefined && (!Array.isArray(account.models) || account.models.some(model => !model || typeof model.slug !== 'string' || typeof model.display_name !== 'string'))) throw new Error('ChatGPT 模型配置无效')
  }
  if (state.activeAccountId !== undefined && !ids.has(state.activeAccountId as string)) throw new Error('ChatGPT 活动账号不存在')
}

export function llmConfigPath(root: string): string {
  return resolveProjectPath(root, '.llm.yaml', { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export function piConfigPath(root: string, name: string): string {
  return resolveProjectPath(root, path.join('pi', name), { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export function validateModelUrl(value: string): void {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || /\$\{|[{}]/.test(value)) throw new Error('模型请求地址必须是无凭据的 HTTP(S) URL')
}

function validate(entries: LLMProviderConfig[]): void {
  if (!Array.isArray(entries)) throw new Error('LLM 配置的 llm 必须是列表')
  const providers = new Set<string>()
  for (const entry of entries) {
    if (!entry || typeof entry.provider !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/.test(entry.provider)
      || ['__proto__', 'constructor', 'prototype', CHATGPT_PROVIDER_ID].includes(entry.provider) || providers.has(entry.provider)) throw new Error('LLM 配置的 Provider ID 无效或重复')
    providers.add(entry.provider)
    if (typeof entry.API_KEY !== 'string' || !entry.API_KEY.trim()) throw new Error('LLM 配置的 API_KEY 不能为空')
    if (typeof entry.url !== 'string') throw new Error('LLM 配置的 url 无效')
    validateModelUrl(entry.url)
    if (!isModelIdList(entry.models) || new Set(entry.models).size !== entry.models.length) throw new Error('LLM 配置的 models 必须是不重复的模型 ID 列表')
  }
}

function validateDocument(data: LLMConfigDocument): void {
  validate(data.llm)
  validateChatGPT(data.chatgpt)
  validateSettings(data.settings)
  if (data.providers !== undefined && !isMapping(data.providers)) throw new Error('模型供应商配置无效')
}

export function readLLMDocument(root: string): LLMConfigDocument {
  const file = llmConfigPath(root)
  if (!fs.existsSync(file)) return { llm: [] }
  if (fs.statSync(file).size > 1024 * 1024) throw new Error('LLM 配置文件过大')
  // Parser diagnostics can contain source lines with credentials. Never expose them.
  try {
    const document = parseDocument(fs.readFileSync(file, 'utf8'))
    if (document.errors.length) throw new Error()
    const data = document.toJS({ maxAliasCount: 0 })
    if (!data || typeof data !== 'object') throw new Error()
    validateDocument(data)
    return data
  } catch { throw new Error('LLM 配置无效，请检查 .llm.yaml 的格式和字段') }
}

/** Each mutation applies to the latest project config and replaces it atomically. */
export function updateLLMDocument(root: string, change: (data: LLMConfigDocument) => void): void {
  const data = readLLMDocument(root)
  change(data)
  validateDocument(data)
  const content = stringify(data, { aliasDuplicateObjects: false })
  if (Buffer.byteLength(content) > 1024 * 1024) throw new Error('LLM 配置文件过大')
  writeTextFileAtomicSync(llmConfigPath(root), content)
}

export function readLLMConfig(root: string): LLMProviderConfig[] {
  return readLLMDocument(root).llm
}

export function updateLLMConfig(root: string, change: (entries: LLMProviderConfig[]) => void): void {
  updateLLMDocument(root, data => change(data.llm))
}

export function readChatGPTConfig<T>(root: string): T | undefined {
  return readLLMDocument(root).chatgpt as T | undefined
}

export function writeChatGPTConfig(root: string, value: { accounts: unknown[] }): void {
  updateLLMDocument(root, data => { data.chatgpt = { ...value, selectedModels: data.chatgpt?.selectedModels } })
}
