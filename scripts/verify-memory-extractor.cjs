const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  process.env.PI_OFFLINE = '1'
  const runtime = await loadPiFixture(`
    export { initPromptLoader } from './src/main/llm/prompt-loader'
    export { generateChatTitle } from './src/main/llm/conversation/model-requests'
    export { createMemoryExtractor } from './src/main/llm/memory/extractor'
    export { updateModelConfig } from './src/main/project/model-config-store'
    export { patchAISettings } from './src/main/project/ai-settings-store'
    export { setApiKey } from './src/main/desktop/secretStore'
  `, 'memory-extractor')
  const captures = [], accounting = []
  const controller = new AbortController()
  const plan = { read: ['/memory/人物.md'], edits: [] }
  let output = '<observations>作者反馈</observations>\n<memory-plan>' + JSON.stringify(plan) + '</memory-plan>'
  const server = http.createServer(async (request, response) => {
    let body = ''
    request.setEncoding('utf8')
    for await (const part of request) body += part
    const { model, messages, reasoning_effort } = JSON.parse(body)
    captures.push({ model, messages, reasoning_effort })
    if (model === 'unavailable') {
      response.writeHead(403, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Unavailable' } }))
      return
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    if (output === null) {
      response.write(': waiting\n\n')
      controller.abort()
      return
    }
    const chunk = { id: 'memory', object: 'chat.completion.chunk', model, created: 1 }
    response.write('data: ' + JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { content: output }, finish_reason: null }] }) + '\n\n')
    response.end('data: ' + JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 15, completion_tokens: 5, total_tokens: 20 } }) + '\n\ndata: [DONE]\n\n')
  })
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-memory-extractor-'))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const provider = 'fixture'
    const ids = ['unavailable', 'observer', 'main']
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1'
    assert(runtime.setApiKey(provider, 'fixture', root, baseUrl).ok)
    await runtime.updateModelConfig(root, provider, { api: 'openai-completions', baseUrl, models: ids.map(id => ({ id, thinkingLevelMap: { low: 'low', high: 'high', off: 'off' } })) })
    runtime.patchAISettings(root, { defaultProvider: provider, defaultModel: 'main', selectedModels: { [provider]: ids },
      auxiliaryModels: [{ provider, model: 'main' }],
      auxiliaryTasks: {
        memory: { independent: true, models: ids.slice(0, 2).map(model => ({ provider, model, effort: 'high' })) },
        title: { independent: true, models: [{ provider, model: 'observer', effort: 'low' }] },
      } })
    runtime.initPromptLoader(path.resolve(__dirname, '..'))
    const previous = output
    output = '人物偏好'
    assert.equal((await runtime.generateChatTitle(root, { provider, model: 'main', userPrompt: '生成标题' })).success, true)
    const title = captures.pop()
    assert.equal(title.model, 'observer')
    assert.equal(title.reasoning_effort, 'low')
    output = previous
    const extract = runtime.createMemoryExtractor(root, { provider, model: 'main' }, controller.signal,
      (report, model) => accounting.push({ report, model }))
    const run = () => extract('请输出人物偏好', [
      { id: 'old', role: 'assistant', text: '前一轮成稿', current: false },
      { id: 'new', role: 'user', text: '不要替人物解释情绪', current: true },
    ], { brief: '项目专用简报' })
    assert.deepEqual(await run(), plan)
    assert.deepEqual(captures.map(c => c.model), ['unavailable', 'observer'])
    assert.equal(captures.at(-1).reasoning_effort, 'high')
    const { messages } = captures.at(-1)
    assert.match(messages[0].content, /请输出人物偏好/)
    assert.doesNotMatch(messages[0].content, /项目专用简报|前一轮成稿/)
    assert.match(messages.at(-1).content, /项目专用简报.*"current":false.*前一轮成稿.*"current":true.*不要替人物解释情绪/s)
    assert.equal(accounting.at(-1).report.stages[0].stage, 'memory')
    assert.equal(accounting.at(-1).report.usage.totalTokens, 20)
    assert.deepEqual(accounting.at(-1).model, { provider, model: 'observer' })
    output = '<observations>无需修改</observations>'
    assert.deepEqual(await run(), { read: [], edits: [] })
    output += '<memory-plan>{broken}</memory-plan>'
    await assert.rejects(run(), SyntaxError)
    output = null
    await assert.rejects(run())
    await assert.rejects(run(), { name: 'AbortError' })
    assert.deepEqual(captures.map(c => c.model), ['unavailable', 'observer', 'observer', 'observer', 'observer'])
    console.log('Verified Mastra inline extraction, isolated context, Pi fallback, usage, malformed plans and cancellation.')
  } finally {
    server.close()
    server.closeAllConnections()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
