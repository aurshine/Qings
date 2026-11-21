const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { parse } = require('yaml')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  // Transport fixtures compare the bundled baseline; dynamic catalogs have their own local-server check.
  const originalOffline = process.env.PI_OFFLINE
  process.env.PI_OFFLINE = '1'
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-model-runtime-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-model-other-'))
  globalThis.__modelKeys = new Map([[root, 'key-project-a'], [other, 'key-project-b']])
  const runtime = await loadPiFixture(`export { getModelCatalog } from './src/main/llm/models/project-model-runtime'; export { resolveClientConfig } from './src/main/llm/models/model-resolver'; export { readModelConfig, updateModelConfig } from './src/main/project/model-config-store'; export { readAISettings, saveAISettings } from './src/main/project/ai-settings-store'; export { generateChatTitle } from './src/main/llm/conversation/model-requests'; export { initPromptLoader } from './src/main/llm/prompt-loader';`, 'model-transports', {
    '../../desktop/secretStore': 'export const getApiKey = (provider, root) => ({ key: globalThis.__modelKeys.get(root) ?? "", encrypted: true });',
  })
  const captures = []
  let responseMode = 'error'
  const server = http.createServer((request, response) => {
    let content = ''
    request.on('data', data => { content += data })
    request.on('end', () => {
      captures.push({ path: request.url, headers: request.headers, body: JSON.parse(content) })
      if (responseMode !== 'error') {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        if (responseMode === 'hang') { response.write(': waiting\n\n'); return }
        const chunk = { id: 'title', object: 'chat.completion.chunk', model: 'writer', created: 1 }
        if (responseMode === 'title-budget') {
          // A short visible title can still require more than 128 output tokens.
          const complete = JSON.parse(content).max_tokens >= 256
          response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { reasoning_content: 'Considering the user request.' }, finish_reason: null }] })}\n\n`)
          if (complete) response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { content: '场景设计' }, finish_reason: null }] })}\n\n`)
          response.end(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: complete ? 'stop' : 'length' }], usage: { prompt_tokens: 20, completion_tokens: complete ? 200 : 128, total_tokens: complete ? 220 : 148 } })}\n\ndata: [DONE]\n\n`)
          return
        }
        response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { content: '场景设计' }, finish_reason: null }] })}\n\n`)
        response.end(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 } })}\n\ndata: [DONE]\n\n`)
        return
      }
      response.writeHead(400, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'fixture captured', type: 'invalid_request_error' } }))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
    const models = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai'].map(api => ({ id: api, api, baseUrl }))
    await runtime.updateModelConfig(root, 'fixture', { api: 'openai-completions', baseUrl, models })
    await runtime.updateModelConfig(other, 'fixture', { api: 'openai-completions', baseUrl, models })
    await runtime.updateModelConfig(root, 'inherited', { api: 'openai-completions', baseUrl, models: [{ id: 'writer' }] })
    assert(!Object.hasOwn((await runtime.readModelConfig(root)).inherited.models[0], 'baseUrl'))
    assert.equal((await runtime.resolveClientConfig(root, { provider: 'inherited', model: 'writer' })).model.baseUrl, baseUrl)
    const changedBaseUrl = `${baseUrl}/changed`
    await runtime.updateModelConfig(root, 'inherited', { api: 'openai-completions', baseUrl: changedBaseUrl, models: [{ id: 'writer' }] })
    assert.equal((await runtime.resolveClientConfig(root, { provider: 'inherited', model: 'writer' })).model.baseUrl, changedBaseUrl, 'Inherited model URL must follow the current provider default')
    const catalog = await runtime.getModelCatalog(root)
    const native = await import('@earendil-works/pi-coding-agent')
    const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai')
    const builtin = await native.ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false })
    assert.deepEqual(catalog.find(provider => provider.id === 'openai').models.map(model => model.id), builtin.getModels('openai').map(model => model.id))
    assert.equal(catalog.find(provider => provider.id === 'fixture').models.length, 4)
    assert(catalog.every(provider => provider.models.every(model => !Object.hasOwn(model, 'headers'))))
    assert(!JSON.stringify(catalog).includes('key-project'))
    const a = await runtime.resolveClientConfig(root, { provider: 'fixture', model: 'openai-completions' })
    const b = await runtime.resolveClientConfig(other, { provider: 'fixture', model: 'openai-completions' })
    assert.equal((await a.runtime.getAuth(a.model)).auth.apiKey, 'key-project-a')
    assert.equal((await b.runtime.getAuth(b.model)).auth.apiKey, 'key-project-b')
    globalThis.__modelKeys.set(root, '')
    process.env.OPENAI_API_KEY = 'global-key-must-not-be-used'
    await assert.rejects(runtime.resolveClientConfig(root, { provider: 'openai', model: builtin.getModels('openai')[0].id }), /未配置 API Key/)
    assert.equal((await a.runtime.getAuth(a.model)).auth.apiKey, 'key-project-a')
    globalThis.__modelKeys.set(root, 'key-project-a')
    await assert.rejects(runtime.resolveClientConfig(root, { provider: 'fixture', model: 'unregistered', transport: { api: 'openai-responses', baseUrl } }), /未.*注册/)
    const configFile = path.join(root, '.Qings/.llm.yaml')
    const authoritative = fs.readFileSync(configFile, 'utf8')
    for (const config of [
      { baseUrl: 'file:///secret', models: [] }, { baseUrl: 'https://user:password@example.test', models: [] },
      { baseUrl, apiKey: 'secret', models: [] }, { baseUrl, headers: { Authorization: 'secret' }, models: [] },
      { baseUrl, models: [{}] },
    ]) await assert.rejects(runtime.updateModelConfig(root, 'unsafe', config))
    assert.equal(fs.readFileSync(configFile, 'utf8'), authoritative)
    for (const model of models) {
      const bound = await runtime.resolveClientConfig(root, { provider: 'fixture', model: model.id, max_tokens: 24, timeout: 5000 })
      assert.deepEqual(bound.model.input, ['text'], 'Unknown custom models must use Pi metadata defaults')
      assert.equal(bound.model.reasoning, false)
      await bound.runtime.completeSimple(bound.model, { systemPrompt: 'Instruction', messages: [{ role: 'user', content: 'hello', timestamp: 1 }] }, { ...bound.options, maxRetries: 0 })
      const captured = captures.at(-1)
      assert(captured, model.api)
      assert(!Object.hasOwn(captured.body, 'temperature'), `${model.api} must use the provider's default temperature`)
      assert(!Object.hasOwn(captured.body.generationConfig ?? {}, 'temperature'), 'Gemini must use its default temperature')
      if (model.api === 'openai-completions') { assert.match(captured.path, /chat\/completions/); assert.equal(captured.body.messages.at(-1).content, 'hello') }
      if (model.api === 'openai-responses') { assert.match(captured.path, /responses/); assert(captured.body.input) }
      if (model.api === 'anthropic-messages') { assert.match(captured.path, /messages/); assert.equal(captured.headers['x-api-key'], 'key-project-a') }
      if (model.api === 'google-generative-ai') { assert.match(captured.path, /streamGenerateContent/); assert(captured.body.contents) }
    }
    assert.equal(captures.length, 4)
    runtime.initPromptLoader(path.resolve(__dirname, '..'))
    await runtime.updateModelConfig(root, 'title-fixture', { api: 'openai-completions', baseUrl,
      models: [{ id: 'writer', samplingParams: { max_tokens: 9999 } }] })
    responseMode = 'title'
    let titleUsage
    assert.deepEqual(await runtime.generateChatTitle(root, { provider: 'title-fixture', model: 'writer', userPrompt: '设计场景' }, usage => { titleUsage = usage }), { success: true, title: '场景设计' })
    const titleBody = captures.at(-1).body
    assert.equal(titleBody.messages.length, 1, 'The title task must reach the server as one user message without system instructions')
    assert.equal(titleBody.messages[0].role, 'user')
    // PromptLoader canonicalizes CRLF before rendering on every platform.
    assert.equal(titleBody.messages[0].content, fs.readFileSync(path.resolve(__dirname, '../prompts/chat-title.md'), 'utf8').replace(/\r\n/g, '\n').replace('{userPrompt}', '设计场景').trim())
    assert.equal(titleBody.reasoning_effort, 'none', 'Native Pi transport must forward the local title off switch')
    assert.equal(titleBody.max_tokens, 1024, 'Model sampling defaults must not bypass the title budget')
    assert.match(titleBody.messages[0].content, /<user_message>\n设计场景\n<\/user_message>/)
    assert.equal(titleUsage.usage.output, 4)
    responseMode = 'title-budget'
    assert.deepEqual(await runtime.generateChatTitle(root, { provider: 'title-fixture', model: 'writer', userPrompt: '设计场景' }, usage => { titleUsage = usage }), { success: true, title: '场景设计' }, 'The generation budget must leave room for reasoning before a short title')
    assert.equal(titleUsage.usage.output, 200, 'Record all output tokens, including reasoning')
    responseMode = 'hang'
    const beforeTimeout = captures.length
    assert.equal((await runtime.generateChatTitle(root, { provider: 'title-fixture', model: 'writer', userPrompt: 'hello', timeout: 500 })).success, false)
    assert.equal(captures.length, beforeTimeout + 1, 'Optional title work must not retry stalled requests')
    responseMode = 'error'
    await runtime.saveAISettings(root, { defaultProvider: 'fixture', defaultModel: 'openai-completions', defaultThinkingLevel: 'off', modelThinkingLevels: {} })
    const { settings } = parse(fs.readFileSync(configFile, 'utf8'))
    assert.equal(settings.defaultProvider, 'fixture')
    assert.equal(settings.defaultModel, 'openai-completions')
    assert.equal(settings.aiTemperature, undefined)
    assert(!Object.hasOwn(runtime.readAISettings(root), 'aiTemperature'))
    assert(!fs.existsSync(path.join(root, '.Qings/pi/sampling.json')), 'Saving model settings must not create a sampling file')
    assert(!JSON.stringify(settings).includes('key-project'))
    console.log('Verified native API transports, title off/budget enforcement and stream deadlines, URL security, credentials and Pi settings persistence.')
  } finally {
    if (originalOffline === undefined) delete process.env.PI_OFFLINE
    else process.env.PI_OFFLINE = originalOffline
    delete process.env.OPENAI_API_KEY
    delete globalThis.__modelKeys
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(other, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
