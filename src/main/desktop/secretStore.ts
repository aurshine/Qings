import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import writeFileAtomic from 'write-file-atomic'
import { randomUUID } from 'crypto'
import { readLLMConfig, updateLLMConfig, readChatGPTConfig, writeChatGPTConfig } from '../project/llm-config-store'

export function setApiKey(endpoint: string, key: string, root: string, url?: string): { ok: boolean; encrypted: boolean; error?: string } {
  try {
    const reference = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(key)
    if (key.startsWith('$') && !reference) throw new Error('环境变量格式应为 $变量名')
    const resolvedKey = reference ? process.env[reference[1]] : key
    if (!resolvedKey?.trim()) throw new Error(reference ? `环境变量 ${reference[1]} 未设置或为空` : 'API Key 不能为空')
    updateLLMConfig(root, entries => {
      const current = entries.find(entry => entry.provider === endpoint)
      if (current) { current.API_KEY = resolvedKey; if (url) current.url = url }
      else entries.push({ provider: endpoint, API_KEY: resolvedKey, url: url ?? '', models: [] })
    })
    return { ok: true, encrypted: false }
  } catch {
    return { ok: false, encrypted: false, error: 'API Key 保存失败，请检查密钥、环境变量与 .Qings/.llm.yaml 配置' }
  }
}

export function getApiKey(endpoint: string, root: string): { key: string; encrypted: boolean } {
  return { key: readLLMConfig(root).find(entry => entry.provider === endpoint)?.API_KEY ?? '', encrypted: false }
}

export function deleteApiKey(endpoint: string, root: string): boolean {
  try {
    updateLLMConfig(root, entries => {
      const index = entries.findIndex(entry => entry.provider === endpoint)
      if (index >= 0) entries.splice(index, 1)
    })
    return true
  } catch { return false }
}

export function hasApiKey(endpoint: string, root: string): boolean {
  return !!getApiKey(endpoint, root).key
}

// OAuth records share the project file but are never exposed by API-key IPC.
export function readChatGPTSecret<T>(root: string): T | undefined {
  return readChatGPTConfig<T>(root)
}
export function writeChatGPTSecret(root: string, value: { accounts: unknown[] }): void {
  writeChatGPTConfig(root, value)
}
export function getChatGPTHostId(): string {
  const file = path.join(app.getPath('userData'), 'chatgpt-host.json')
  if (fs.existsSync(file)) {
    const { hostId } = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(hostId)) throw new Error('ChatGPT 主机标识损坏')
    return hostId
  }
  const hostId = `urn:uuid:${randomUUID()}`
  writeFileAtomic.sync(file, JSON.stringify({ hostId }), { fsync: true })
  return hostId
}
