const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

function referencePng(transparent = false) {
  const { crc32, deflateSync } = require('node:zlib')
  function chunk(name, data) {
    const result = Buffer.alloc(data.length + 12)
    result.writeUInt32BE(data.length)
    result.write(name, 4)
    data.copy(result, 8)
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
    return result
  }
  const width = 1672, height = 941
  const header = Buffer.from([0,0,0,0, 0,0,0,0, 8,2,0,0,0])
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  const pixels = Buffer.alloc((width * 3 + 1) * height)
  let seed = 42
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const offset = (width * 3 + 1) * y + 1 + x * 3
      const v = (seed >>> 28) + (x >> 3)
      pixels[offset] = v
      pixels[offset + 1] = v
      pixels[offset + 2] = v
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    ...(transparent ? [chunk('tRNS', Buffer.from([0,255,0,0,0,255]))] : []), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-chatgpt-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-chatgpt-other-'))
  const originalFetch = globalThis.fetch, originalOffline = process.env.PI_OFFLINE
  delete process.env.PI_OFFLINE
  const { generateKeyPair, exportJWK, SignJWT } = await import('jose')
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const key = { ...await exportJWK(publicKey), kid: 'fixture', alg: 'RS256', use: 'sig' }
  let nonce, client, verifierChallenge, mode = 'complete', refreshes = 0, tokenFailure = false, badIdentity = false, badNonce = false, consent = true, revokeOK = true
  let modelFailure
  let subject = 'subject-a'
  let modelListRequests = 0, holdNextModels = false, releaseModels
  let publishedModelIds = []
  const defaultLevels = ['low', 'medium', 'high', 'xhigh', 'max']
  const inference = [], grants = []
  const signedIdentity = async () => new SignJWT({ nonce: badNonce ? 'wrong-nonce' : nonce, email: 'same@example.test' }).setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
    .setIssuer('https://auth.openai.com').setAudience(badIdentity ? 'wrong-client' : client).setSubject(subject).setIssuedAt().setExpirationTime('1h').sign(privateKey)
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes('/.well-known/jwks.json')) return json({ keys: [key] })
    if (url.endsWith('/.well-known/openid-configuration')) return json({ revocation_endpoint: 'https://auth.openai.com/revoke' })
    if (url.endsWith('/revoke')) return json({}, revokeOK ? 200 : 503)
    if (url.endsWith('/oauth/token')) {
      const body = new URLSearchParams(init.body)
      grants.push(Object.fromEntries(body))
      if (tokenFailure) return json({ error: 'invalid_grant' }, 400)
      if (body.get('grant_type') === 'refresh_token') {
        refreshes++
        await new Promise(resolve => setTimeout(resolve, 20))
        return json({ access_token: 'renewed-access', refresh_token: 'rotated-refresh', expires_in: 3600 })
      }
      assert.equal(body.get('client_id'), client)
      assert.equal(crypto.createHash('sha256').update(body.get('code_verifier')).digest('base64url'), verifierChallenge)
      assert.equal(body.get('resource'), 'https://api.openai.com/v1')
      return json({ access_token: 'fixture-access', refresh_token: 'fixture-refresh', id_token: await signedIdentity(), expires_in: 14400,
        scope: consent ? 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct' : 'openid profile email' })
    }
    if (url === 'https://api.openai.com/v1/models') {
      modelListRequests++
      if (holdNextModels) { holdNextModels = false; await new Promise(resolve => { releaseModels = resolve }) }
      if (modelFailure === 'network') throw new TypeError('fetch failed')
      if (modelFailure === 'timeout') return new Promise((_resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error('Fixture did not receive the model request abort')), 7000)
        init.signal.addEventListener('abort', () => { clearTimeout(deadline); reject(init.signal.reason) }, { once: true })
      })
      if (modelFailure === 'invalid') return new Response('<html>invalid</html>')
      if (modelFailure === 'missing-models') return json(null)
      if (modelFailure) return json({ detail: 'unavailable' }, modelFailure)
      assert.match(new Headers(init.headers).get('Authorization'), /Bearer (fixture|renewed)-access/)
      return json({ models: [{ slug: 'fixture-chatgpt', display_name: 'Account model', visibility: 'list', context_window: publishedModelIds.length ? 272000 : -1 }, ...publishedModelIds.map(slug => ({ slug, display_name: slug, visibility: 'list',
        ...(slug === 'gpt-6.1-terra' ? { supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, { effort: 'ultra' }] } : {}),
        ...(slug === 'gpt-6-luna' ? { context_window: 196608, max_context_window: 872000, supported_reasoning_levels: [{ effort: 'none' }, ...defaultLevels.map(effort => ({ effort }))] } : {}),
      })), { slug: 'hidden', display_name: 'Hidden', visibility: 'hidden' }] })
    }
    if (url === 'https://api.openai.com/v1/responses') {
      const body = JSON.parse(init.body)
      inference.push({ body, auth: new Headers(init.headers).get('Authorization') })
      const response = { id: 'resp_fixture', status: 'completed', model: body.model, output: [{ type: 'message', id: 'msg_fixture', role: 'assistant', content: [{ type: 'output_text', text: 'Connected', annotations: [] }] }], usage: { input_tokens: 12, output_tokens: 2, total_tokens: 14 } }
      let events
      if (mode === 'failed') events = [{ type: 'response.failed', response: { status: 'failed', error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Plan limit' } } }]
      else if (mode === 'incomplete') events = [{ type: 'response.incomplete', response: { ...response, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } }]
      else if (mode === 'interrupted') events = [{ type: 'response.created', response: { ...response, status: 'in_progress' } }]
      else if (mode === 'wait') return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))
      else if (mode === 'tool') events = [{ type: 'response.output_item.done', output_index: 0, item: { type: 'function_call', id: 'fc_fixture', call_id: 'call_fixture', name: 'read', arguments: '{"path":"/fiction/chapter.md"}' } }, { type: 'response.completed', response }]
      else events = [{ type: 'response.output_item.added', output_index: 0, item: response.output[0] }, { type: 'response.output_text.delta', output_index: 0, delta: 'Connected' }, { type: 'response.output_item.done', output_index: 0, item: response.output[0] }, { type: 'response.completed', response }]
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
    }
    throw new Error(`Unexpected network destination: ${url}`)
  }
  const api = await loadPiFixture(`export { readChatGPTConfig, writeChatGPTConfig, updateLLMConfig, readLLMConfig } from './src/main/project/llm-config-store'; export { readAISettings, patchAISettings } from './src/main/project/ai-settings-store'; export * from './src/main/llm/models/chatgpt-auth'; export * from './src/main/llm/models/chatgpt-provider'; export * from './src/main/llm/models/project-model-runtime'; export * from './src/main/llm/models/model-resolver'; export * from './src/main/project/model-config-store'; export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime'; export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';`, 'chatgpt', {
    '../../desktop/secretStore': `export const getApiKey = () => ({key: '', encrypted: true});
      import { readChatGPTConfig, writeChatGPTConfig } from './src/main/project/llm-config-store';
      export const readChatGPTSecret = readChatGPTConfig;
      export const writeChatGPTSecret = writeChatGPTConfig;
      export const getChatGPTHostId = () => 'urn:uuid:11111111-1111-4111-8111-111111111111';`,
  })
  globalThis.__chatGPTSecrets = { get: api.readChatGPTConfig, set: api.writeChatGPTConfig }
  api.updateLLMConfig(root, entries => entries.push({ provider: 'deepseek', API_KEY: 'coexisting-api-key', url: 'https://api.deepseek.com', models: [] }))
  let lastURL
  const browser = async value => {
    const url = new URL(value)
    lastURL = url
    nonce = url.searchParams.get('nonce')
    verifierChallenge = url.searchParams.get('code_challenge')
    client = url.searchParams.get('client_id') === 'dynamic_agent_client' ? `oaiapp_${grants.length + 1}` : url.searchParams.get('client_id')
    assert.equal(url.origin, 'https://auth.openai.com')
    assert.equal(url.searchParams.get('ext_agent_host_id'), 'urn:uuid:11111111-1111-4111-8111-111111111111')
    const callback = new URL(url.searchParams.get('redirect_uri'))
    assert.equal(callback.hostname, '127.0.0.1')
    assert.equal(callback.pathname, '/auth/callback')
    const wrong = new URL(callback)
    wrong.search = new URLSearchParams({ state: 'wrong', error: 'access_denied' })
    assert.equal((await originalFetch(wrong)).status, 400, 'Wrong-state errors must not cancel the pending login')
    callback.search = new URLSearchParams({ state: url.searchParams.get('state'), code: 'fixture-code', client_id: client })
    assert.equal((await originalFetch(callback)).status, 200)
    assert.equal((await originalFetch(callback)).status, 400, 'Callbacks must be consumed once')
  }
  try {
    let state = await api.signInChatGPT(root, undefined, browser)
    assert.equal(lastURL.searchParams.get('agent_name_hint'), 'Qings')
    assert.equal(state.firstPlanUse, true)
    assert.equal(state.accounts[0].sharing, true)
    assert(!JSON.stringify(state).includes('fixture-access'))
    assert(!JSON.stringify(state).includes('fixture-refresh'))
    assert(fs.readFileSync(path.join(root, '.llm.yaml'), 'utf8').includes('fixture-refresh'), 'Login must persist plaintext OAuth in the unified YAML')
    const first = state.activeAccountId
    api.patchAISettings(root, { defaultProvider: 'chatgpt', defaultModel: 'fixture-chatgpt', selectedModels: { chatgpt: ['fixture-chatgpt'] } })
    assert.equal(api.getChatGPTState(root).activeAccountId, first, 'Saving model selection must preserve the active account')
    assert.equal(api.getChatGPTState(root).accounts[0].connected, true, 'Saving model selection must preserve OAuth tokens')
    await api.signInChatGPT(root, first, browser)
    assert.deepEqual(api.readAISettings(root).selectedModels.chatgpt, ['fixture-chatgpt'], 'Reauthorization must preserve model selection')
    assert.equal(lastURL.searchParams.has('agent_name_hint'), false)
    assert.equal(lastURL.searchParams.has('id_token_hint'), true)
    assert.equal(api.getChatGPTState(root).accounts.length, 1, 'Reauthorization must reuse registration')
    assert.equal(api.getChatGPTState(other).accounts.length, 0, 'Accounts must stay project scoped')
    await api.refreshChatGPTModels(root)
    assert.deepEqual(api.getChatGPTConnection(root).models.map(model => model.slug), ['fixture-chatgpt'])
    const catalog = await api.getModelCatalog(root)
    assert.equal(catalog.find(provider => provider.id === 'chatgpt').configured, true)
    assert.equal(catalog.find(provider => provider.id === 'chatgpt').models[0].contextWindow, 0, 'Unknown window capacity must not be presented as a verified capability')
    assert.deepEqual(catalog.find(provider => provider.id === 'chatgpt').models[0].thinkingLevels, defaultLevels)
    const automatic = async () => (await api.getModelCatalog(root, 'automatic')).find(item => item.id === 'chatgpt')
    const beforeAuto = modelListRequests
    await automatic()
    assert.equal(modelListRequests, beforeAuto, 'Focus must reuse a fresh model list')
    const realNow = Date.now
    let now = realNow()
    Date.now = () => now
    try {
      modelFailure = 'network'
      now += 30 * 60_000
      for (const minutes of [1, 5, 15, 30]) {
        const before = modelListRequests
        const failed = await automatic()
        assert.match(failed.error, /无法连接/)
        assert.equal(failed.models[0].id, 'fixture-chatgpt')
        now += minutes * 60_000 - 1
        assert.equal((await automatic()).error, failed.error)
        assert.equal(modelListRequests, before + 1)
        now++
      }
      modelFailure = 401
      assert.equal((await automatic()).authorizationRequired, true)
      const blocked = modelListRequests
      now += 60 * 60_000
      await automatic()
      assert.equal(modelListRequests, blocked)
      modelFailure = undefined
      await Promise.all([automatic(), api.getModelCatalog(root)])
      assert.equal((await automatic()).error, undefined)
      assert.equal(modelListRequests, blocked + 1)
    } finally { Date.now = realNow }
    for (const [failure, reason] of [[401, /HTTP 401.*重新登录/], [403, /HTTP 403.*套餐用量授权/], [429, /限流.*HTTP 429/],
      [503, /服务暂时不可用.*HTTP 503/], ['network', /无法连接.*网络或代理/], ['timeout', /超时.*5 秒/],
      ['invalid', /无效的 JSON/], ['missing-models', /缺少有效的 models 字段/]]) {
      modelFailure = failure
      const fallback = (await api.getModelCatalog(root)).find(provider => provider.id === 'chatgpt')
      assert.equal(fallback.models[0].id, 'fixture-chatgpt')
      assert.match(fallback.error, reason)
    }
    modelFailure = undefined
    assert(!JSON.stringify(catalog).includes('fixture-access'))
    await assert.rejects(api.updateModelConfig(root, 'chatgpt', { baseUrl: 'https://attacker.test', models: [] }), /不能/)
    api.patchAISettings(root, { ...api.readAISettings(root), modelThinkingLevels: { 'chatgpt/fixture-chatgpt': 'off' } })
    await assert.rejects(api.resolveClientConfig(root, { provider: 'chatgpt', model: 'fixture-chatgpt', reasoning_effort: 'off' }), /不支持/)
    const config = await api.resolveClientConfig(root, { provider: 'chatgpt', model: 'fixture-chatgpt' })
    assert.equal(config.reasoningEffort, undefined, 'Unavailable saved effort must fall back to automatic')
    const context = { systemPrompt: 'You write stories.', messages: [{ role: 'user', content: 'hello', timestamp: 1 }], tools: [{ name: 'read', description: 'Read', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } }] }
    let message = await config.runtime.completeSimple(config.model, context, { maxTokens: 77, temperature: 1, maxRetries: 0,
      onPayload: payload => ({ ...payload, model: 'unauthorized-model', max_output_tokens: 999, store: true, background: true }) })
    assert.equal(message.stopReason, 'stop')
    assert.equal(message.provider, 'chatgpt')
    assert.equal(message.content[0].text, 'Connected')
    assert.equal(message.usage.totalTokens, 14)
    let capture = inference.at(-1)
    assert.equal(capture.auth, 'Bearer fixture-access')
    assert.equal(capture.body.store, false)
    assert.equal(capture.body.stream, true)
    assert.equal(capture.body.model, 'fixture-chatgpt')
    assert.equal(capture.body.reasoning.effort, undefined, 'Automatic must leave the service default intact')
    for (const level of defaultLevels) {
      const configured = await api.resolveClientConfig(root, { provider: 'chatgpt', model: 'fixture-chatgpt', reasoning_effort: level })
      await configured.runtime.completeSimple(configured.model, context, { ...configured.options, maxRetries: 0 })
      assert.equal(inference.at(-1).body.reasoning.effort, level)
    }
    for (const key of ['max_output_tokens', 'temperature', 'background', 'tools']) assert(!Object.hasOwn(capture.body, key))
    assert.equal(capture.body.input[0].type, 'additional_tools')
    assert(capture.body.input.some(item => item.role === 'developer'))
    // Account slugs can precede Pi's catalog. Verify the wire payload, not just stored attachments.
    const { pathToFileURL } = require('node:url')
    const { loadPhoton } = await import(pathToFileURL(path.resolve('node_modules/@earendil-works/pi-coding-agent/dist/utils/photon.js')).href)
    const photon = await loadPhoton()
    const raster = new photon.PhotonImage(new Uint8Array(4 * 4 * 4).fill(255), 4, 4)
    const image = { type: 'image', mimeType: 'image/png', data: Buffer.from(raster.get_bytes()).toString('base64') }
    raster.free()
    const original = referencePng()
    const opaque = { ...image, data: original }
    const transparent = { ...image, data: referencePng(true) }
    for (const content of [[opaque, transparent], [opaque]]) {
      await config.runtime.completeSimple(config.model, { ...context, messages: [{ role: 'user', content, timestamp: 1 }] }, { maxRetries: 0 })
      const sent = inference.at(-1).body.input.find(item => item.role === 'user').content
      const url = sent[0].image_url
      assert.match(url.slice(0, 30), /^data:image\/jpeg;base64,/)
      assert(url.length < original.length / 2)
      const decoded = photon.PhotonImage.new_from_byteslice(Buffer.from(url.split(',')[1], 'base64'))
      assert.deepEqual([decoded.get_width(), decoded.get_height()], [1672, 941])
      decoded.free()
      assert.equal(opaque.data, original)
      if (content.length > 1) assert(sent[1].image_url === 'data:image/png;base64,' + transparent.data)
    }
    const imageURL = `data:${image.mimeType};base64,${image.data}`
    for (const content of [[image], [{ type: 'text', text: 'Describe the reference' }, image, image]]) {
      await config.runtime.completeSimple(config.model, { ...context, messages: [{ role: 'user', content, timestamp: 1 }] }, { maxRetries: 0 })
      const sent = inference.at(-1).body.input.find(item => item.role === 'user').content
      assert.deepEqual(sent.filter(part => part.type === 'input_image').map(part => part.image_url), content.filter(part => part.type === 'image').map(() => imageURL), 'Account-only model silently lost uploaded images')
      assert(!JSON.stringify(sent).includes('image omitted'))
    }
    api.initializeRuntimeConfiguration(path.resolve(__dirname, '../resources/ai'))
    const { SessionManager } = await import('@earendil-works/pi-coding-agent')
    const manager = SessionManager.inMemory(root)
    await api.runPiSession(config, 'Describe images.', { role: 'user', content: [image], timestamp: 1 }, [], undefined, undefined, { cwd: root, sessionManager: manager })
    assert.equal(inference.at(-1).body.input.filter(item => item.role === 'user').flatMap(item => item.content).filter(part => part.type === 'input_image').length, 1, 'AgentSession lost the image')
    await api.runPiSession(config, 'Describe images.', { role: 'user', content: 'Use the previous reference.', timestamp: 2 }, [], undefined, undefined, { cwd: root, sessionManager: manager })
    assert.equal(inference.at(-1).body.input.filter(item => item.role === 'user').flatMap(item => item.content).filter(part => part.type === 'input_image').length, 1, 'Continuation lost the historical image')
    const modelIds = ['gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna']
    const withModelIds = globalThis.__chatGPTSecrets.get(root)
    withModelIds.accounts[0].models.push(...modelIds.map(slug => ({ slug, display_name: slug })))
    globalThis.__chatGPTSecrets.set(root, withModelIds)
    for (const model of modelIds) {
      const reasoning = await api.resolveClientConfig(root, { provider: 'chatgpt', model, reasoning_effort: 'max' })
      assert(reasoning.model.input.includes('image'))
      await reasoning.runtime.completeSimple(reasoning.model, context, { ...reasoning.options, maxRetries: 0 })
      assert.equal(inference.at(-1).body.reasoning.effort, 'max')
      assert(inference.at(-1).body.include.includes('reasoning.encrypted_content'))
      assert(!Object.hasOwn(inference.at(-1).body, 'chatGPTAutoReasoning'), 'Host intent leaked onto the wire')
    }
    publishedModelIds = modelIds
    const published = (await api.getModelCatalog(root)).find(provider => provider.id === 'chatgpt')
    const luna = await api.resolveClientConfig(root, { provider: 'chatgpt', model: 'gpt-6-luna' })
    assert.equal((await api.resolveClientConfig(root, { provider: 'chatgpt', model: 'fixture-chatgpt' })).model.contextWindow, 272000)
    assert.equal(published.models.find(model => model.id === 'fixture-chatgpt').contextWindow, 272000)
    assert.equal(luna.model.contextWindow, 196608, 'Use the account default window for compaction')
    assert.equal(published.models.find(model => model.id === 'gpt-6-luna').contextWindow, 196608)
    for (const level of [undefined, 'off', 'high']) {
      await api.runPiSession(luna, 'Write stories.', { role: 'user', content: 'hello', timestamp: 1 }, [], undefined, undefined, { cwd: root, reasoningEffort: level })
      assert.equal(inference.at(-1).body.reasoning.effort, level === 'off' ? 'none' : level, `Agent reasoning intent lost: ${level}`)
      assert(inference.at(-1).body.include.includes('reasoning.encrypted_content'))
    }
    await assert.rejects(api.resolveClientConfig(root, { provider: 'chatgpt', model: 'gpt-6.1-sol', reasoning_effort: 'off' }), /不支持/)
    await assert.rejects(api.resolveClientConfig(root, { provider: 'chatgpt', model: 'gpt-6.1-terra', reasoning_effort: 'minimal' }), /不支持/)
    const terraView = published.models.find(model => model.id === 'gpt-6.1-terra')
    assert.deepEqual(terraView.thinkingLevels, ['low', 'high'], 'Declared tiers must override local capabilities')
    assert.deepEqual((await api.readLocalModelCatalog(root)).find(provider => provider.id === 'chatgpt').models.find(model => model.id === terraView.id).thinkingLevels, ['low', 'high'])
    await assert.rejects(api.resolveClientConfig(root, { provider: 'chatgpt', model: 'gpt-6.1-terra', reasoning_effort: 'off' }), /不支持/)
    assert.deepEqual(published.models.find(model => model.id === 'gpt-6.1-sol').thinkingLevels, defaultLevels)
    assert.deepEqual(published.models.find(model => model.id === 'gpt-6-luna').thinkingLevels, ['off', ...defaultLevels])
    const offConfig = await api.resolveClientConfig(root, { provider: 'chatgpt', model: 'gpt-6-luna', reasoning_effort: 'off' })
    await offConfig.runtime.completeSimple(offConfig.model, context, { ...offConfig.options, maxRetries: 0 })
    assert.equal(inference.at(-1).body.reasoning.effort, 'none', 'Direct caller lost explicit off')
    mode = 'tool'
    const tool = await config.runtime.completeSimple(config.model, context, { maxRetries: 0 })
    assert.equal(tool.stopReason, 'toolUse')
    assert.equal(tool.content[0].name, 'read')
    mode = 'complete'
    await config.runtime.completeSimple(config.model, { ...context, messages: [...context.messages, tool, { role: 'toolResult', toolCallId: tool.content[0].id, toolName: 'read', content: [{ type: 'text', text: 'Chapter' }], isError: false, timestamp: 2 }] }, { maxRetries: 0 })
    const items = inference.at(-1).body.input
    assert.equal(items.find(item => item.type === 'function_call').call_id, items.find(item => item.type === 'function_call_output').call_id)
    await config.runtime.completeSimple(config.model, { ...context, messages: [...context.messages, tool, { role: 'toolResult', toolCallId: tool.content[0].id, toolName: 'read', content: [image], isError: false, timestamp: 2 }] }, { maxRetries: 0 })
    assert.equal(inference.at(-1).body.input.find(item => item.type === 'function_call_output').output[0].image_url, imageURL, 'Tool result lost its image')
    for (const failure of ['incomplete', 'interrupted', 'failed']) {
      mode = failure
      message = await config.runtime.completeSimple(config.model, context, { maxRetries: 0 })
      assert.equal(message.stopReason, 'error', failure)
      if (failure === 'incomplete') assert.equal(message.usage.totalTokens, 14, 'Incomplete responses must retain returned usage')
      if (failure === 'failed') assert.match(message.errorMessage, /subscription_sharing_usage_limit_exceeded/)
    }
    const saved = globalThis.__chatGPTSecrets.get(root)
    saved.accounts[0].tokens.expires = 0
    globalThis.__chatGPTSecrets.set(root, saved)
    assert.deepEqual(await Promise.all([api.getChatGPTAccess(root, first), api.getChatGPTAccess(root, first)]), ['renewed-access', 'renewed-access'])
    assert.equal(refreshes, 1, 'Concurrent requests must not race rotating refresh tokens')
    assert.equal(globalThis.__chatGPTSecrets.get(root).accounts[0].tokens.refresh, 'rotated-refresh')
    subject = 'subject-b'
    state = await api.signInChatGPT(root, undefined, browser)
    const second = state.activeAccountId
    assert.equal(state.accounts.length, 2, 'Equal emails must not merge registrations')
    assert.notEqual(first, second)
    await api.selectChatGPTAccount(root, first)
    holdNextModels = true
    const beforeSwitch = modelListRequests
    const previousCatalog = api.getModelCatalog(root)
    for (let count = 0; count < 100 && modelListRequests === beforeSwitch; count++) await new Promise(resolve => setTimeout(resolve, 5))
    assert.equal(modelListRequests, beforeSwitch + 1)
    await api.selectChatGPTAccount(root, second)
    await api.getModelCatalog(root)
    assert.equal(modelListRequests, beforeSwitch + 2, 'Switching accounts must start discovery even when the previous account is still loading')
    releaseModels()
    await previousCatalog
    mode = 'complete'
    await config.runtime.completeSimple(config.model, context, { maxRetries: 0 })
    assert.equal(inference.at(-1).auth, 'Bearer renewed-access', 'An active turn must remain bound to its original account after switching')
    badIdentity = true
    await assert.rejects(api.signInChatGPT(root, second, browser), /aud/)
    assert.equal(api.getChatGPTState(root).activeAccountId, second)
    badIdentity = false
    badNonce = true
    await assert.rejects(api.signInChatGPT(root, second, browser), /身份校验/)
    badNonce = false
    subject = 'wrong-subject'
    await assert.rejects(api.signInChatGPT(root, second, browser), /身份与所选账号不一致/)
    subject = 'subject-b'
    consent = false
    await api.signInChatGPT(root, second, browser)
    assert.equal(api.getChatGPTState(root).accounts[1].connected, true)
    assert.equal(api.getChatGPTState(root).accounts[1].sharing, false)
    await assert.rejects(api.getChatGPTAccess(root, second), /授权/)
    consent = true
    state = await api.signInChatGPT(root, second, browser)
    assert.equal(lastURL.searchParams.get('prompt'), 'consent')
    assert.equal(state.firstPlanUse, false, 'Welcome must not repeat after reconnecting')
    tokenFailure = true
    const beforeFailure = state.accounts.length
    await assert.rejects(api.signInChatGPT(root, undefined, browser), /invalid_grant/)
    assert.equal(api.getChatGPTState(root).accounts.length, beforeFailure + 1, 'Registration survives code failure')
    assert.equal(api.getChatGPTState(root).activeAccountId, second, 'Failed new sign-in must not replace active account')
    tokenFailure = false
    await api.selectChatGPTAccount(root, first)
    mode = 'wait'
    const beforePending = inference.length
    const pending = config.runtime.completeSimple(config.model, context, { maxRetries: 0 })
    for (let count = 0; count < 100 && inference.length === beforePending; count++) await new Promise(resolve => setTimeout(resolve, 5))
    assert.equal(inference.length, beforePending + 1, 'The cancellation fixture must first open its request')
    revokeOK = false
    const logout = await api.signOutChatGPT(root, first)
    assert.equal(logout.revoked, false)
    assert.equal((await pending).stopReason, 'aborted')
    assert.equal(logout.state.accounts[0].connected, false)
    assert.equal(api.getChatGPTState(root).accounts[1].connected, true, 'Logout must not erase another account')
    await assert.rejects(api.getChatGPTAccess(root, first), /登录/)
    tokenFailure = true
    const terminalState = globalThis.__chatGPTSecrets.get(root)
    terminalState.accounts[1].tokens.expires = 0
    globalThis.__chatGPTSecrets.set(root, terminalState)
    await assert.rejects(api.getChatGPTAccess(root, second), /invalid_grant/)
    assert.equal(api.getChatGPTState(root).accounts[1].connected, false, 'Terminal refresh errors must stop renewable requests')
    tokenFailure = false
    await assert.rejects(api.signInChatGPT(other, undefined, async value => {
      const url = new URL(value), callback = new URL(url.searchParams.get('redirect_uri'))
      callback.search = new URLSearchParams({ state: url.searchParams.get('state'), error: 'access_denied' })
      await originalFetch(callback)
    }), /未获授权/)
    await assert.rejects(api.signInChatGPT(other, undefined, async () => { api.cancelChatGPTSignIn(other) }), /取消/)
    assert.equal(api.readLLMConfig(root)[0].API_KEY, 'coexisting-api-key', 'Login, refresh and logout must preserve API keys')
    console.log('Verified unified YAML persistence, ChatGPT OAuth/account isolation, image wire payloads and history/tools, GPT-6 metadata, auto/off/explicit reasoning, encrypted reasoning retention, official request limits, terminal failures and logout cancellation.')
  } finally {
    globalThis.fetch = originalFetch
    if (originalOffline === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = originalOffline
    delete globalThis.__chatGPTSecrets
    fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(other, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
