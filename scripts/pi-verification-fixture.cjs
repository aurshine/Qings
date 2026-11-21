const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

exports.loadPiFixture = async function (contents, suffix = '', overrides = {}) {
  // Existing API-key fixtures do not grant ChatGPT accounts or OS credential access.
  overrides = Object.fromEntries(Object.entries(overrides).map(([name, source]) => [name, name.endsWith('/secretStore') && !source.includes('readChatGPTSecret')
    ? `${source}\nexport const readChatGPTSecret = () => undefined; export const writeChatGPTSecret = () => { throw new Error('Unexpected OAuth write'); }; export const getChatGPTHostId = () => { throw new Error('Unexpected OAuth login'); };` : source]))
  const artifact = path.resolve(__dirname, `.verify-pi-${process.pid}-${suffix || Date.now()}.mjs`)
  await require('esbuild').build({
    stdin: { contents, resolveDir: path.resolve(__dirname, '..'), loader: 'ts' },
    bundle: true, packages: 'external', platform: 'node', format: 'esm', outfile: artifact,
    define: { __dirname: JSON.stringify(path.resolve(__dirname, '../out/main')) },
    plugins: [require('./module-path-fixture.cjs').modulePathPlugin(), { name: 'isolate-desktop', setup(build) {
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(overrides, args.path) ? { path: args.path, namespace: 'override' } : undefined)
      build.onLoad({ filter: /.*/, namespace: 'override' }, args => ({ contents: overrides[args.path], resolveDir: path.resolve(__dirname, '..') }))
      build.onResolve({ filter: /desktop\/debug-log$/ }, () => ({ path: 'log', namespace: 'mock' }))
      build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'mock' }))
      build.onLoad({ filter: /^log$/, namespace: 'mock' }, () => ({ contents: 'export const withProjectLogContext = (_root, work) => work(); export const logInfo = () => {}; export const logWarn = () => {}; export const logError = (area, error) => { if (process.env.QINGS_VERIFY_DEBUG) console.error(area, error) }; export const describeToolArgs = () => ({});' }))
      build.onLoad({ filter: /^electron$/, namespace: 'mock' }, () => ({ contents: 'export const net = {}; export const app = {}; export const safeStorage = {}; export const utilityProcess = {};' }))
    } }],
  })
  try { return await import(pathToFileURL(artifact).href) } finally { fs.unlinkSync(artifact) }
}

exports.modelFixture = async function () {
  const { createAssistantMessageEventStream } = await import('@earendil-works/pi-ai')
  const descriptor = { id: 'fixture', name: 'fixture', api: 'openai-completions', provider: 'fixture', baseUrl: 'http://fixture.invalid', reasoning: false, input: ['text', 'image'], contextWindow: 4000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  const usage = { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 12, cost: { ...descriptor.cost, total: 0 } }
  const assistant = (content, extra = {}) => ({ role: 'assistant', api: descriptor.api, provider: descriptor.provider, model: descriptor.id, content: [{ type: 'text', text: content }], usage, stopReason: 'stop', timestamp: Date.now(), ...extra })
  const stream = response => {
    const result = createAssistantMessageEventStream()
    queueMicrotask(() => {
      result.push({ type: 'start', partial: response })
      response.content.forEach((block, contentIndex) => {
        if (block.type === 'text' && block.text) {
          result.push({ type: 'text_start', contentIndex, partial: response })
          result.push({ type: 'text_delta', contentIndex, delta: block.text, partial: response })
          result.push({ type: 'text_end', contentIndex, content: block.text, partial: response })
        }
      })
      result.push(['error', 'aborted'].includes(response.stopReason) ? { type: 'error', reason: response.stopReason, error: response } : { type: 'done', reason: response.stopReason, message: response })
      result.end(response)
    })
    return result
  }
  return { descriptor, usage, assistant, stream }
}

/** Native runtime used by deterministic session tests, with an explicitly registered fixture provider. */
exports.projectModelFixture = async function (model, stream) {
  const { ModelRuntime } = await import('@earendil-works/pi-coding-agent')
  const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai')
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false })
  runtime.registerNativeProvider({ id: model.provider, name: 'Fixture',
    auth: { apiKey: { name: 'Fixture key', resolve: async () => ({ auth: { apiKey: 'fixture' } }) } },
    getModels: () => [model], stream: (_model, context, options) => stream(context, options), streamSimple: (_model, context, options) => stream(context, options),
  })
  await runtime.setRuntimeApiKey(model.provider, 'fixture')
  return { runtime, model, options: {} }
}
