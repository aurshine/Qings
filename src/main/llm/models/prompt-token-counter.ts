import type { Api, Model } from '@earendil-works/pi-ai'
import type { ContextBreakdown } from '../../../shared/ai-contracts'
import { sha256Hex } from '../../desktop/content-hash'

type ObjectBody = Record<string, unknown>
type CountResult = Promise<ContextBreakdown | undefined>

const SAMPLE = { role: 'user', content: '.' }
const TIMEOUT_MS = 3500
const CACHE_SIZE = 64
const CACHE_AGE_MS = 15 * 60_000
const FAILED_CACHE_AGE_MS = 30_000
const cache = new Map<string, { expires: number; count: CountResult }>()

interface CountRequest {
  path: string
  field: string
  bodies: [ObjectBody, ObjectBody?, ObjectBody?]
  tokenize?: { baseUrl: string; model: string }
}

function object(value: unknown): ObjectBody | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ObjectBody : undefined
}

function toolsFrom(value: unknown): ObjectBody[] {
  return Array.isArray(value) ? value.map(object).filter(item => item !== undefined) : []
}

function systemMessages(value: unknown): ObjectBody[] {
  return toolsFrom(value).filter(item => (item.role === 'system' || item.role === 'developer') && item.content !== undefined)
}

function openAIRequests(model: Model<Api>, payload: ObjectBody): CountRequest[] {
  const chat = model.api === 'openai-completions'
  const system = systemMessages(chat ? payload.messages : payload.input)
  const tools = toolsFrom(payload.tools)
  const requests: CountRequest[] = []
  const baseUrl = new URL(model.baseUrl)
  const allowChatCount = chat && baseUrl.hostname !== 'api.openai.com'
  if (allowChatCount) {
    const base = { model: model.id, messages: [SAMPLE], reasoning_effort: payload.reasoning_effort,
      chat_template_kwargs: payload.chat_template_kwargs, enable_thinking: payload.enable_thinking }
    const withSystem = { ...base, messages: [...system, SAMPLE] }
    requests.push({ path: '/chat/completions/input_tokens', field: 'input_tokens',
      bodies: [base, system.length ? withSystem : undefined, tools.length ? { ...withSystem, tools } : undefined] })
  }
  const base = { model: model.id, input: [SAMPLE], reasoning: chat ? undefined : payload.reasoning }
  const withSystem = { ...base, input: [...system, SAMPLE], instructions: payload.instructions }
  const responseTools = chat ? tools.map(tool => ({ ...object(tool.function ?? tool.custom), type: tool.type })) : tools
  requests.push({ path: '/responses/input_tokens', field: 'input_tokens', bodies: [base,
    system.length || payload.instructions ? withSystem : undefined,
    tools.length ? { ...withSystem, tools: responseTools } : undefined] })
  if (allowChatCount) {
    // Earlier llama.cpp servers expose the renderer and tokenizer at the unversioned root.
    baseUrl.pathname = baseUrl.pathname.replace(/\/v1\/?$/, '')
    requests.push({ ...requests[0], path: '/apply-template', field: 'prompt', tokenize: { baseUrl: baseUrl.href, model: model.id } })
  }
  return requests
}

function anthropicRequest(model: Model<Api>, payload: ObjectBody, headers: Headers): CountRequest {
  const betas = Array.isArray(payload.betas) ? payload.betas.filter((value): value is string => typeof value === 'string') : []
  if (betas.length) headers.append('anthropic-beta', betas.join(','))
  const base = { model: model.id, messages: [SAMPLE], thinking: payload.thinking }
  const withSystem = { ...base, system: payload.system }
  return { path: `/v1/messages/count_tokens${betas.length ? '?beta=true' : ''}`, field: 'input_tokens', bodies: [base,
    payload.system ? withSystem : undefined, toolsFrom(payload.tools).length ? { ...withSystem, tools: payload.tools } : undefined] }
}

function geminiRequest(model: Model<Api>, payload: ObjectBody): CountRequest {
  const id = model.id.replace(/^models\//, '')
  const config = object(payload.config) ?? {}
  const contents = [{ role: SAMPLE.role, parts: [{ text: SAMPLE.content }] }]
  const base = { model: `models/${id}`, contents }
  const instruction = config.systemInstruction
  const withSystem = { ...base, systemInstruction: typeof instruction === 'string' ? { parts: [{ text: instruction }] } : instruction }
  return { path: `/models/${encodeURIComponent(id)}:countTokens`, field: 'totalTokens', bodies: [
    { generateContentRequest: base }, instruction ? { generateContentRequest: withSystem } : undefined,
    toolsFrom(config.tools).length ? { generateContentRequest: { ...withSystem, tools: config.tools, toolConfig: config.toolConfig } } : undefined,
  ] }
}

function countEndpoint(base: string, path: string): URL {
  const url = new URL(base)
  const suffix = new URL(path, url.origin)
  url.pathname = url.pathname.replace(/\/+$/, '') + suffix.pathname
  suffix.searchParams.forEach((value, key) => url.searchParams.set(key, value))
  url.hash = ''
  return url
}

async function postCount(endpoint: URL, headers: Headers, signal: AbortSignal, body: ObjectBody) {
  const response = await fetch(endpoint, { method: 'POST', headers, signal, redirect: 'error', body: JSON.stringify(body) })
  if (!response.ok) {
    await response.body?.cancel()
    if ([404, 405, 501].includes(response.status)) return undefined
    throw new Error('Token count request failed')
  }
  const reply = object(await response.json())
  if (!reply) throw new Error('Invalid token count response')
  return reply
}

async function measure(baseUrl: string, headers: Headers, requests: CountRequest[], signal: AbortSignal): CountResult {
  for (const { path, field, bodies: [baseline, system, full], tokenize } of requests) {
    const endpoint = countEndpoint(tokenize?.baseUrl ?? baseUrl, path)
    const count = async (body: ObjectBody) => {
      const reply = await postCount(endpoint, headers, signal, body)
      if (!reply) return undefined
      const value = reply[field]
      if (tokenize && typeof value === 'string') {
        const tokenized = await postCount(countEndpoint(tokenize.baseUrl, '/tokenize'), headers, signal,
          { model: tokenize.model, content: value, add_special: true, parse_special: true })
        if (Array.isArray(tokenized?.tokens)) return tokenized.tokens.length
      } else if (!tokenize && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
      throw new Error('Invalid token count')
    }
    const baseTokens = await count(baseline)
    if (baseTokens === undefined) continue
    const [systemTokens, allTokens] = await Promise.all([system ? count(system) : baseTokens, full ? count(full) : undefined])
    if (systemTokens === undefined || systemTokens < baseTokens || full && (allTokens === undefined || allTokens < systemTokens)) return undefined
    return { source: 'api', systemPrompt: systemTokens - baseTokens, toolDefinitions: (allTokens ?? systemTokens) - systemTokens }
  }
  return undefined
}

/** The resolver supplies the same model and project credential already authorized for generation. */
export function createPromptTokenCounter(model: Model<Api>, key: string) {
  const api = model.api
  if (api !== 'openai-completions' && api !== 'openai-responses' && api !== 'anthropic-messages' && api !== 'google-generative-ai') return undefined
  return (rawPayload: unknown): CountResult => {
    const payload = object(rawPayload)
    if (!payload) return Promise.resolve(undefined)
    const headers = new Headers({ 'content-type': 'application/json' })
    let requests: CountRequest[]
    if (api === 'anthropic-messages') {
      headers.set('anthropic-version', '2023-06-01')
      if (key.includes('sk-ant-oat') || model.provider === 'github-copilot') headers.set('authorization', `Bearer ${key}`)
      else headers.set('x-api-key', key)
      requests = [anthropicRequest(model, payload, headers)]
    } else if (api === 'google-generative-ai') {
      headers.set('x-goog-api-key', key)
      requests = [geminiRequest(model, payload)]
    } else {
      headers.set('authorization', `Bearer ${key}`)
      requests = openAIRequests(model, payload)
    }
    for (const [name, value] of Object.entries(model.headers ?? {})) if (value !== undefined) headers.set(name, value)

    const fingerprint = sha256Hex(JSON.stringify([model.baseUrl, [...headers.entries()], requests]))
    const cached = cache.get(fingerprint)
    if (cached && cached.expires > Date.now()) return cached.count
    cache.delete(fingerprint)
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!)
    const entry = { expires: Date.now() + CACHE_AGE_MS, count: measure(model.baseUrl, headers, requests, AbortSignal.timeout(TIMEOUT_MS)).catch(() => undefined) }
    cache.set(fingerprint, entry)
    void entry.count.then(result => { if (!result) entry.expires = Date.now() + FAILED_CACHE_AGE_MS })
    return entry.count
  }
}
