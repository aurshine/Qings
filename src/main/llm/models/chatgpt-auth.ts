import { randomBytes, randomUUID, createHash } from 'node:crypto'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { readChatGPTSecret, writeChatGPTSecret, getChatGPTHostId } from '../../desktop/secretStore'
import { CHATGPT_API_URL, type ChatGPTStateView } from '../../../shared/chatgpt'
import { readChatGPTReasoningEfforts } from './chatgpt-reasoning'

const ISSUER = 'https://auth.openai.com'
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`
const DIRECT_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = `openid profile email offline_access resource.invoke ${DIRECT_SCOPE}`
const LOGIN_TIMEOUT_MS = 5 * 60_000
const MODEL_LIST_TIMEOUT_MS = 5_000
const RETRY_MINUTES = [1, 5, 15, 30]
class AuthorizationRequired extends Error {}
interface Discovery {
  failures: number
  nextAttempt: number
  lastRefreshedAt?: number
  error?: string
  authorizationRequired?: boolean
}
const discoveries = new Map<string, Discovery>()
const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`))
interface ChatGPTModelEntry { slug: string; display_name: string; contextWindow?: number; reasoningEfforts?: string[] }
interface Tokens { access: string; refresh?: string; idToken?: string; expires: number; scopes: string[] }
interface Account { id: string; label: string; clientId: string; subject?: string; email?: string; tokens?: Tokens; models?: ChatGPTModelEntry[]; planNoticeShown?: boolean }
interface State { accounts: Account[]; activeAccountId?: string }
const locks = new Map<string, Promise<unknown>>()
const logins = new Map<string, AbortController>()
const requests = new Map<string, Set<AbortController>>()

function identity(root: string): string { const real = fs.realpathSync(root); return process.platform === 'win32' ? real.toLowerCase() : real }
function read(root: string): State { return readChatGPTSecret<State>(root) ?? { accounts: [] } }
async function locked<T>(root: string, work: () => Promise<T>): Promise<T> {
  const key = identity(root), previous = locks.get(key) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(work)
  locks.set(key, next)
  try { return await next } finally { if (locks.get(key) === next) locks.delete(key) }
}
function view(state: State): ChatGPTStateView {
  return { activeAccountId: state.activeAccountId, accounts: state.accounts.map(account => ({ id: account.id, label: account.label, email: account.email,
    connected: !!account.tokens, sharing: !!account.tokens?.scopes.includes(DIRECT_SCOPE) })) }
}
export function getChatGPTState(root: string): ChatGPTStateView { return view(read(root)) }
function requireAccount(state: State, id: string | undefined): Account {
  const account = state.accounts.find(item => item.id === id)
  if (!account) throw new Error('请选择已保存的 ChatGPT 账号，或添加账号')
  return account
}
export async function selectChatGPTAccount(root: string, id: string): Promise<ChatGPTStateView> {
  return locked(root, async () => {
    const state = read(root)
    requireAccount(state, id)
    state.activeAccountId = id
    writeChatGPTSecret(root, state)
    return view(state)
  })
}
async function tokenRequest(body: URLSearchParams, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const response = await fetch(TOKEN_URL, { method: 'POST', body, signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(20_000)]),
    redirect: 'error', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } })
  const data = await response.json() as Record<string, unknown>
  // Do not include token endpoint bodies, URLs or credentials in diagnostics.
  if (!response.ok && data.error === 'invalid_grant') throw new AuthorizationRequired(`ChatGPT 授权失败 (${response.status})：授权已失效，请重新登录 [invalid_grant]`)
  if (!response.ok) throw new Error(`ChatGPT 授权失败 (${response.status})`)
  return data
}
function tokensFrom(data: Record<string, unknown>, previous?: Tokens): Tokens {
  if (typeof data.access_token !== 'string' || !data.access_token || typeof data.expires_in !== 'number' || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new Error('ChatGPT 返回的凭据无效')
  if (data.token_type !== undefined && String(data.token_type).toLowerCase() !== 'bearer') throw new Error('ChatGPT 返回的令牌类型无效')
  return { access: data.access_token, refresh: typeof data.refresh_token === 'string' ? data.refresh_token : previous?.refresh,
    idToken: typeof data.id_token === 'string' ? data.id_token : previous?.idToken, expires: Date.now() + data.expires_in * 1000,
    scopes: typeof data.scope === 'string' ? data.scope.split(/\s+/) : previous?.scopes ?? [] }
}
async function verifyChatGPTIdentity(idToken: string, clientId: string, nonce: string) {
  const { payload } = await jwtVerify(idToken, jwks, { issuer: ISSUER, audience: clientId, requiredClaims: ['sub', 'exp', 'iat'], clockTolerance: 5 })
  if (!payload.sub || payload.nonce !== nonce) throw new Error('ChatGPT 登录身份校验失败')
  return { subject: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined }
}
export function cancelChatGPTSignIn(root: string): void { logins.get(identity(root))?.abort() }
export async function signInChatGPT(root: string, profileId: string | undefined, openBrowser: (url: string) => Promise<void>): Promise<ChatGPTStateView> {
  const key = identity(root)
  if (logins.has(key)) throw new Error('ChatGPT 登录正在进行')
  const controller = new AbortController()
  logins.set(key, controller)
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LOGIN_TIMEOUT_MS)])
  let server: ReturnType<typeof createServer> | undefined
  try {
    const initial = read(root), existing = profileId ? requireAccount(initial, profileId) : undefined
    // Check project credential storage before opening a browser or issuing credentials.
    writeChatGPTSecret(root, initial)
    const hostId = getChatGPTHostId(), stateValue = randomBytes(32).toString('base64url'), nonce = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    let resolveCallback!: (value: { code: string; clientId: string }) => void
    let rejectCallback!: (error: Error) => void
    const callback = new Promise<{ code: string; clientId: string }>((resolve, reject) => { resolveCallback = resolve; rejectCallback = reject })
    // Attach immediately: an abort while the browser opens must not become unhandled.
    void callback.catch(() => {})
    let consumed = false
    server = createServer((request, response) => {
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Content-Type', 'text/plain; charset=utf-8')
      let url: URL
      try { url = new URL(request.url ?? '/', 'http://127.0.0.1') } catch { response.writeHead(400); response.end('Invalid callback'); return }
      if (request.method !== 'GET' || url.pathname !== '/auth/callback') { response.writeHead(404); response.end('Not found'); return }
      if (consumed || url.searchParams.get('state') !== stateValue) { response.writeHead(400); response.end('Invalid state'); return }
      if (url.searchParams.has('error')) {
        consumed = true; response.writeHead(400); response.end('Sign-in declined. Return to Qings.'); rejectCallback(new Error('ChatGPT 登录未获授权')); return
      }
      const clientId = url.searchParams.get('client_id') ?? existing?.clientId
      const code = url.searchParams.get('code')
      if (!code || !clientId || clientId === 'dynamic_agent_client' || existing && existing.clientId !== clientId) {
        response.writeHead(400); response.end('Invalid registration'); return
      }
      consumed = true
      response.end('Authorization received. Return to Qings to check the result.')
      resolveCallback({ code, clientId })
    })
    await new Promise<void>((resolve, reject) => { server!.once('error', reject); server!.listen(0, '127.0.0.1', resolve) })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('无法启动 ChatGPT 登录回调')
    const redirectUri = `http://127.0.0.1:${address.port}/auth/callback`
    const abort = () => rejectCallback(new Error('ChatGPT 登录已取消或超时'))
    signal.addEventListener('abort', abort, { once: true })
    try {
      signal.throwIfAborted()
      const url = new URL(`${ISSUER}/api/accounts/authorize`)
      url.search = new URLSearchParams({ client_id: existing?.clientId ?? 'dynamic_agent_client', ext_agent_host_id: hostId,
        response_type: 'code', redirect_uri: redirectUri, resource: CHATGPT_API_URL, scope: SCOPES, state: stateValue, nonce,
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') }).toString()
      if (!existing) url.searchParams.set('agent_name_hint', 'Qings')
      if (existing?.tokens?.idToken) url.searchParams.set('id_token_hint', existing.tokens.idToken)
      if (existing?.email) url.searchParams.set('login_hint', existing.email)
      if (existing?.tokens && !existing.tokens.scopes.includes(DIRECT_SCOPE)) url.searchParams.set('prompt', 'consent')
      try { await openBrowser(url.toString()) } catch { throw new Error('无法打开 ChatGPT 登录浏览器，请重试') }
      const result = await callback
      signal.throwIfAborted()
      const accountId = existing?.id ?? randomUUID()
      // Retain the issued registration even when code exchange fails or expires.
      await locked(root, async () => {
        const saved = read(root)
        if (!existing) saved.accounts.push({ id: accountId, label: `连接 ${saved.accounts.length + 1}`, clientId: result.clientId })
        writeChatGPTSecret(root, saved)
      })
      const data = await tokenRequest(new URLSearchParams({ grant_type: 'authorization_code', client_id: result.clientId,
        code: result.code, code_verifier: verifier, redirect_uri: redirectUri, resource: CHATGPT_API_URL }), signal)
      if (typeof data.id_token !== 'string') throw new Error('ChatGPT 未返回可验证的身份')
      const verified = await verifyChatGPTIdentity(data.id_token, result.clientId, nonce)
      if (existing?.subject && verified.subject !== existing.subject) throw new Error('登录的 ChatGPT 身份与所选账号不一致')
      const tokens = tokensFrom(data)
      signal.throwIfAborted()
      return await locked(root, async () => {
        signal.throwIfAborted()
        const saved = read(root), account = requireAccount(saved, accountId)
        const firstPlanUse = tokens.scopes.includes(DIRECT_SCOPE) && !account.planNoticeShown
        Object.assign(account, verified, { tokens, models: undefined })
        if (firstPlanUse) account.planNoticeShown = true
        saved.activeAccountId = accountId
        writeChatGPTSecret(root, saved)
        discoveries.delete(`${identity(root)}:${accountId}`)
        return { ...view(saved), firstPlanUse }
      })
    } finally { signal.removeEventListener('abort', abort) }
  } finally {
    server?.close(); server?.closeAllConnections()
    if (logins.get(key) === controller) logins.delete(key)
  }
}
export async function getChatGPTAccess(root: string, accountId: string): Promise<string> {
  return locked(root, async () => {
    const state = read(root), account = requireAccount(state, accountId)
    if (!account.tokens) throw new Error('请重新登录 ChatGPT')
    if (!account.tokens.scopes.includes(DIRECT_SCOPE)) throw new Error('请在设置中启用 ChatGPT 套餐用量授权')
    if (account.tokens.expires - Date.now() < 60_000) {
      if (!account.tokens.refresh) throw new AuthorizationRequired('ChatGPT 授权已到期，请重新登录')
      try {
        const data = await tokenRequest(new URLSearchParams({ grant_type: 'refresh_token', client_id: account.clientId, refresh_token: account.tokens.refresh, resource: CHATGPT_API_URL }))
        if (typeof data.id_token === 'string') {
          const { payload } = await jwtVerify(data.id_token, jwks, { issuer: ISSUER, audience: account.clientId, requiredClaims: ['sub', 'exp', 'iat'], clockTolerance: 5 })
          if (payload.sub !== account.subject) throw new Error('ChatGPT 刷新身份与所选账号不一致')
        }
        account.tokens = tokensFrom(data, account.tokens)
        writeChatGPTSecret(root, state)
      } catch (error) {
        if (error instanceof AuthorizationRequired) { account.tokens = undefined; account.models = undefined; writeChatGPTSecret(root, state) }
        throw error
      }
    }
    if (!account.tokens.scopes.includes(DIRECT_SCOPE)) throw new AuthorizationRequired('ChatGPT 套餐用量授权已关闭，请重新授权')
    return account.tokens.access
  })
}
export function getChatGPTConnection(root: string) {
  try {
    const state = read(root), account = state.accounts.find(item => item.id === state.activeAccountId)
    return { accountId: account?.id, sharing: !!account?.tokens?.scopes.includes(DIRECT_SCOPE), models: account?.models ?? [], error: undefined as string | undefined }
  } catch {
    return { accountId: undefined, sharing: false, models: [] as ChatGPTModelEntry[], error: '无法读取 ChatGPT 凭据，请检查 .llm.yaml 后重新登录' }
  }
}
export function discoveryStatus(root: string, accountId?: string) {
  const entry = accountId ? discoveries.get(`${identity(root)}:${accountId}`) : undefined
  if (!entry) return {}
  const { lastRefreshedAt, error, authorizationRequired } = entry
  return { lastRefreshedAt, error, authorizationRequired }
}

export function canDiscoverChatGPTModels(root: string, accountId: string) {
  const entry = discoveries.get(`${identity(root)}:${accountId}`)
  return !entry || Date.now() >= entry.nextAttempt
}

export async function discoverChatGPTModels(root: string, accountId: string) {
  const key = `${identity(root)}:${accountId}`
  const entry: Discovery = discoveries.get(key) ?? { failures: 0, nextAttempt: 0 }
  const connection = getChatGPTConnection(root)
  if (!connection.sharing || connection.accountId !== accountId || process.env.PI_OFFLINE !== undefined) return
  discoveries.set(key, entry)
  try {
    await refreshChatGPTModels(root)
    entry.lastRefreshedAt = Date.now()
    entry.nextAttempt = entry.lastRefreshedAt + 30 * 60_000
    entry.failures = 0
    entry.error = undefined
    entry.authorizationRequired = false
  } catch (cause) {
    entry.error = cause instanceof Error ? cause.message : 'ChatGPT 模型列表读取失败'
    entry.authorizationRequired = cause instanceof AuthorizationRequired
    const delay = RETRY_MINUTES[Math.min(entry.failures++, RETRY_MINUTES.length - 1)]
    entry.nextAttempt = entry.authorizationRequired ? Infinity : Date.now() + delay * 60_000
    throw cause
  }
}

export async function refreshChatGPTModels(root: string): Promise<void> {
  const { accountId, sharing } = getChatGPTConnection(root)
  if (!accountId || !sharing || process.env.PI_OFFLINE !== undefined) return
  const access = await getChatGPTAccess(root, accountId)
  const signal = AbortSignal.timeout(MODEL_LIST_TIMEOUT_MS)
  const timeoutMessage = `模型列表请求超时（${MODEL_LIST_TIMEOUT_MS / 1000} 秒），请检查网络后重试`
  const response = await fetch(`${CHATGPT_API_URL}/models`, { redirect: 'error', signal, headers: { Authorization: `Bearer ${access}` } }).catch(cause => {
    throw new Error(signal.aborted ? timeoutMessage : '无法连接模型列表服务，请检查网络或代理设置后重试', { cause })
  })
  if (!response.ok) {
    const { status } = response
    if (status === 401) throw new AuthorizationRequired('模型列表服务拒绝账号授权（HTTP 401），请重新登录')
    if (status === 403) throw new AuthorizationRequired('模型列表访问被拒绝（HTTP 403），请检查当前账号的套餐用量授权')
    if (status === 429) throw new Error('模型列表请求被限流（HTTP 429），请稍后重试')
    if (status >= 500) throw new Error(`模型列表服务暂时不可用（HTTP ${status}），请稍后重试`)
    throw new Error(`模型列表请求失败（HTTP ${status}）`)
  }
  const data = await response.json().catch(cause => {
    const message = cause instanceof SyntaxError ? '模型列表服务返回了无效的 JSON' : '模型列表响应读取中断，请检查网络后重试'
    throw new Error(signal.aborted ? timeoutMessage : message, { cause })
  }) as { models?: Array<{ slug?: unknown; display_name?: unknown; visibility?: unknown; context_window?: unknown; supported_reasoning_levels?: unknown }> } | null
  if (!Array.isArray(data?.models)) throw new Error('模型列表响应缺少有效的 models 字段')
  const models = data.models.filter(item => item?.visibility === 'list' && typeof item.slug === 'string' && typeof item.display_name === 'string')
    .map(item => ({ slug: item.slug as string, display_name: item.display_name as string,
      contextWindow: typeof item.context_window === 'number' && Number.isSafeInteger(item.context_window) && item.context_window > 0
        ? item.context_window : undefined,
      reasoningEfforts: readChatGPTReasoningEfforts(item.supported_reasoning_levels) }))
  await locked(root, async () => { const state = read(root), account = requireAccount(state, accountId); if (account.tokens) { account.models = models; writeChatGPTSecret(root, state) } })
}
export function trackChatGPTRequest(root: string, accountId: string, controller: AbortController): () => void {
  const key = `${identity(root)}:${accountId}`, active = requests.get(key) ?? new Set<AbortController>()
  active.add(controller); requests.set(key, active)
  return () => { active.delete(controller); if (!active.size) requests.delete(key) }
}
export async function signOutChatGPT(root: string, id: string): Promise<{ state: ChatGPTStateView; revoked: boolean }> {
  cancelChatGPTSignIn(root)
  for (const controller of requests.get(`${identity(root)}:${id}`) ?? []) controller.abort()
  return locked(root, async () => {
    const state = read(root), account = requireAccount(state, id)
    let revoked = !account.tokens?.refresh
    try {
      if (account.tokens?.refresh) {
        const config = await fetch(`${ISSUER}/.well-known/openid-configuration`, { redirect: 'error', signal: AbortSignal.timeout(5_000) })
        const { revocation_endpoint: endpoint } = await config.json() as { revocation_endpoint?: string }
        if (!config.ok || !endpoint || new URL(endpoint).origin !== ISSUER) throw new Error('Invalid revocation endpoint')
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const response = await fetch(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5_000), body: new URLSearchParams({ token: account.tokens.refresh, token_type_hint: 'refresh_token', client_id: account.clientId }) })
            revoked = response.status === 200
            if (response.status < 500) break
          } catch { revoked = false }
          if (!attempt) await delay(200)
        }
      }
    } catch { revoked = false }
    account.tokens = undefined; account.models = undefined
    writeChatGPTSecret(root, state)
    discoveries.delete(`${identity(root)}:${id}`)
    return { state: view(state), revoked }
  })
}
