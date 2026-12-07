const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-model-catalog-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-model-catalog-other-'))
  const originalFetch = globalThis.fetch
  const originalOffline = process.env.PI_OFFLINE
  const originalGlobalKey = process.env.OPENAI_API_KEY
  delete process.env.PI_OFFLINE
  process.env.OPENAI_API_KEY = 'global-key-must-not-be-used'
  globalThis.__catalogKeys = new Map([[root, new Map([['opencode', 'project-zen-key']])]])
  const runtime = await loadPiFixture(`export { getModelCatalog, readLocalModelCatalog, createProjectModelRuntime } from './src/main/llm/models/project-model-runtime'; export { resolveClientConfig } from './src/main/llm/models/model-resolver'; export { readProjectModelCatalog, readProviderModelConfig, updateModelConfig } from './src/main/llm/models/model-settings';`, 'model-catalog', {
    '../../desktop/secretStore': 'export const getApiKey = (provider, root) => ({ key: globalThis.__catalogKeys.get(root)?.get(provider) ?? "", encrypted: true }); export const setApiKey = () => { throw new Error("Unexpected key write") }; export const deleteApiKey = () => false; export const hasApiKey = (provider, root) => !!getApiKey(provider, root).key;',
  })
  const { opencodeProvider } = await import('@earendil-works/pi-ai/providers/opencode')
  const baseline = opencodeProvider().getModels()[0]
  const model = { ...baseline, id: 'qings-remote-fixture', name: 'Remote catalog fixture', contextWindow: 123456, reasoning: true,
    thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: null, xhigh: null, max: null } }
  const requests = []
  let mode = 'ok'
  let heldResponse
  const server = http.createServer((request, response) => {
    requests.push({ path: request.url, headers: request.headers })
    if (mode === 'hang') return
    if (mode === 'hold') { heldResponse = response; return }
    response.writeHead(mode === 'error' ? 403 : 200, { 'content-type': 'application/json', 'last-modified': 'Thu, 01 Jan 2099 00:00:00 GMT', etag: '"catalog-fixture"' })
    response.end(JSON.stringify(mode === 'error' ? { error: 'fixture unavailable' } : [model]))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  globalThis.fetch = (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    assert.equal(url.origin, 'https://pi.dev', 'Only the native Pi catalog may be queried')
    return originalFetch(`http://127.0.0.1:${server.address().port}${url.pathname}${url.search}`, options)
  }
  const cachePath = path.join(root, '.Qings/pi/models-store.json')
  const expireCache = () => {
    const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'))
    cache.opencode.checkedAt = 0
    fs.writeFileSync(cachePath, JSON.stringify(cache))
  }
  const findRemote = catalog => catalog.find(provider => provider.id === 'opencode').models.find(entry => entry.id === model.id)
  try {
    await assert.rejects(runtime.readProjectModelCatalog(root, 'unknown'), /读取模式/)
    assert.equal(await runtime.readProviderModelConfig(root, 'missing'), null)
    const local = await runtime.readProjectModelCatalog(root, 'local')
    assert(local.find(provider => provider.id === 'opencode').models.some(entry => entry.id === baseline.id))
    assert.equal(requests.length, 0, 'Reading a local catalog must never start remote discovery')

    const [catalog, concurrent] = await Promise.all([runtime.readProjectModelCatalog(root, 'refresh'), runtime.getModelCatalog(root)])
    assert(findRemote(catalog), 'A newly published Pi model must appear in the Qings catalog')
    assert.deepEqual(concurrent, catalog)
    assert.equal(requests.length, 1, 'Concurrent catalog readers must share one refresh')
    assert.match(requests[0].path, /^\/api\/models\/providers\/opencode\?types=chat%2Cimage%2Cclassifier$/)
    assert.equal(requests[0].headers.authorization, undefined, 'Pi catalog requests must not send the project key')
    assert.equal(findRemote(catalog).contextWindow, 123456)
    assert.deepEqual(findRemote(catalog).thinkingLevels, ['low', 'medium'])
    assert(!JSON.stringify(catalog).includes('project-zen-key'))
    assert(!fs.readFileSync(cachePath, 'utf8').includes('project-zen-key'))

    const bound = await runtime.resolveClientConfig(root, { provider: 'opencode', model: model.id, reasoning_effort: 'low' })
    assert.equal(bound.model.contextWindow, model.contextWindow, 'Request resolution must restore the same dynamic metadata')
    assert.equal((await bound.runtime.getAuth(bound.model)).auth.apiKey, 'project-zen-key')
    assert.equal(requests.length, 1, 'Chat model resolution must not query the network')
    assert(findRemote(await runtime.getModelCatalog(root)))
    assert.equal(requests.length, 1, 'Pi freshness checks must suppress redundant downloads')

    const isolated = await runtime.getModelCatalog(other)
    assert.equal(findRemote(isolated), undefined, 'A second project must not inherit the first project catalog')
    assert.equal(requests.length, 1, 'Global environment keys must not opt unconfigured providers into catalog updates')
    await assert.rejects(runtime.resolveClientConfig(other, { provider: 'opencode', model: model.id }), /未.*注册/)

    await runtime.updateModelConfig(root, 'opencode', { models: [{ id: 'project-custom', api: 'openai-completions', baseUrl: 'https://project.example/v1' }],
      modelOverrides: { [model.id]: { contextWindow: 654321 } } })
    assert.equal((await runtime.readProviderModelConfig(root, 'opencode')).modelOverrides[model.id].contextWindow, 654321)
    assert.equal(findRemote(await runtime.getModelCatalog(root)).contextWindow, 654321, 'Project overrides must still win over remote metadata')
    assert((await runtime.createProjectModelRuntime(root)).runtime.getModel('opencode', 'project-custom'))

    expireCache()
    mode = 'hold'
    const requested = new Promise(resolve => server.once('request', resolve))
    let refreshFinished = false
    const refreshing = runtime.getModelCatalog(root).then(catalog => { refreshFinished = true; return catalog })
    await requested
    await runtime.updateModelConfig(root, 'opencode', { models: [{ id: 'project-during-refresh', api: 'openai-completions', baseUrl: 'https://project.example/v1' }],
      modelOverrides: { [model.id]: { contextWindow: 654321 } } })
    const duringRefresh = await runtime.readLocalModelCatalog(root)
    assert.equal(refreshFinished, false, 'Local reads must finish while the remote request is pending')
    assert.equal(findRemote(duringRefresh).contextWindow, 654321, 'Local reads must restore persisted remote model metadata')
    assert(duringRefresh.find(provider => provider.id === 'opencode').models.some(entry => entry.id === 'project-during-refresh'))
    heldResponse.writeHead(200, { 'content-type': 'application/json', 'last-modified': 'Thu, 01 Jan 2099 00:00:00 GMT' })
    heldResponse.end(JSON.stringify([model]))
    assert((await refreshing).find(provider => provider.id === 'opencode').models.some(entry => entry.id === 'project-during-refresh'), 'Configuration saved during a refresh must appear in the returned catalog')
    const afterRefresh = requests.length

    expireCache()
    process.env.PI_OFFLINE = '1'
    assert(findRemote(await runtime.getModelCatalog(root)), 'Offline mode must restore cached models')
    assert.equal(requests.length, afterRefresh, 'PI_OFFLINE must suppress network updates')
    delete process.env.PI_OFFLINE
    mode = 'error'
    assert(findRemote(await runtime.getModelCatalog(root)), 'Catalog HTTP failures must retain cached models')
    assert.equal(requests.length, afterRefresh + 1)
    globalThis.__catalogKeys.set(other, new Map([['opencode', 'other-project-key']]))
    const uncached = await runtime.getModelCatalog(other)
    assert.equal(findRemote(uncached), undefined)
    assert(uncached.find(provider => provider.id === 'opencode').models.some(entry => entry.id === baseline.id), 'A first refresh failure must retain the bundled baseline')

    expireCache()
    mode = 'hang'
    const beforeTimeout = requests.length
    const started = Date.now()
    assert(findRemote(await runtime.getModelCatalog(root)), 'Catalog timeouts must retain cached models')
    assert(Date.now() - started < 7000, 'Catalog refresh must have a bounded total wait')
    assert(requests.length > beforeTimeout, 'The timeout check must actually attempt a network refresh')
    assert((await runtime.createProjectModelRuntime(root)).runtime.getModel('opencode', model.id), 'New runtime snapshots must restore persisted models')
    console.log('Verified native Pi catalog updates, concurrent reads, project isolation, metadata/override precedence, cache restoration, offline/HTTP/timeout fallback and chat resolution without network access.')
  } finally {
    globalThis.fetch = originalFetch
    if (originalOffline === undefined) delete process.env.PI_OFFLINE
    else process.env.PI_OFFLINE = originalOffline
    if (originalGlobalKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originalGlobalKey
    delete globalThis.__catalogKeys
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(other, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
