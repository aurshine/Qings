const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

const tool = { name: 'read', label: 'read', description: 'Read a project document', parameters: {
  type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false,
} }
const authorMessage = 'AUTHOR_MESSAGE_DO_NOT_SEND_TO_COUNTER'
const systemText = '共同创作，记住作者的要求。'

function countShape(body) {
  const request = body.generateContentRequest ?? body
  const messages = request.messages ?? request.input ?? request.contents
  const system = request.system ?? request.systemInstruction ?? messages.find(message => message.role === 'system' || message.role === 'developer')?.content
  return { user: messages.at(-1), system, tools: request.tools }
}

async function main() {
  process.env.PI_OFFLINE = '1'
  const application = await loadPiFixture(`
    export { resolveClientConfig } from './src/main/llm/models/model-resolver';
    export { updateModelConfig } from './src/main/project/model-config-store';
    export { ConversationSession, releaseProjectConversations } from './src/main/llm/conversation/conversation-session';
  `, 'context-counting', { '../../desktop/secretStore': 'export const getApiKey = () => ({ key: "count-fixture-key", encrypted: false });' })
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-context-counting-'))
  const captures = []
  let slowCountStarted
  const server = http.createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    const body = JSON.parse(text)
    const pathname = new URL(request.url, 'http://localhost').pathname
    const isCount = /input_tokens|count_tokens|:countTokens|\/apply-template|\/tokenize/.test(pathname)
    captures.push({ pathname, headers: request.headers, body, isCount })
    if (pathname.includes('/redirect-target')) {
      response.writeHead(500).end()
    } else if (isCount) {
      if (pathname.startsWith('/slow/')) {
        slowCountStarted()
        return
      }
      if (pathname.startsWith('/redirect/')) {
        response.writeHead(307, { location: '/redirect-target' }).end()
        return
      }
      if (pathname.startsWith('/missing/') || pathname === '/openai/v1/chat/completions/input_tokens'
        || (pathname.startsWith('/legacy/') && pathname.endsWith('/input_tokens'))) {
        response.writeHead(404).end()
        return
      }
      if (pathname === '/legacy/tokenize') {
        assert.equal(body.model, 'writer')
        assert.equal(body.parse_special, true)
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ tokens: Array(Number(body.content)).fill(1) }))
        return
      }
      const { system, tools } = countShape(body)
      const count = 5 + (system ? JSON.stringify(system).includes('MEMORY_TWO') ? 2120 : 2100 : 0) + (tools?.length ? 2700 : 0)
      const field = pathname.endsWith(':countTokens') ? 'totalTokens' : 'input_tokens'
      const result = pathname === '/legacy/apply-template' ? { prompt: String(count) } : { [field]: count }
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result))
    } else if (/^\/(llama|legacy|missing|redirect|slow)\//.test(pathname)) {
      const chunk = { id: 'context', object: 'chat.completion.chunk', model: body.model, created: 1 }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { content: '已完成。' }, finish_reason: null }] })}\n\n`)
      response.end(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5234, completion_tokens: 8, total_tokens: 5242, prompt_tokens_details: { cached_tokens: 2400 } } })}\n\ndata: [DONE]\n\n`)
    } else {
      response.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Generation payload captured' } }))
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = `http://127.0.0.1:${server.address().port}`
    const configure = async (provider, api, prefix) => {
      await application.updateModelConfig(root, provider, { api, baseUrl: origin + prefix, models: [{ id: 'writer', contextWindow: 20000 }] })
      return application.resolveClientConfig(root, { provider, model: 'writer' })
    }
    for (const [provider, api, prefix, endpoint, header, expectedAuth] of [
      ['openai-fixture', 'openai-completions', '/openai/v1', '/openai/v1/responses/input_tokens', 'authorization', 'Bearer count-fixture-key'],
      ['response-fixture', 'openai-responses', '/response/v1', '/response/v1/responses/input_tokens', 'authorization', 'Bearer count-fixture-key'],
      ['claude-fixture', 'anthropic-messages', '/claude', '/claude/v1/messages/count_tokens', 'x-api-key', 'count-fixture-key'],
      ['gemini-fixture', 'google-generative-ai', '/gemini/v1beta', '/gemini/v1beta/models/writer:countTokens', 'x-goog-api-key', 'count-fixture-key'],
    ]) {
      const model = await configure(provider, api, prefix)
      let generationPayload
      await model.runtime.completeSimple(model.model, { messages: [
        { role: 'system', content: systemText, toolsAdded: [tool], timestamp: 1 },
        { role: 'user', content: authorMessage, timestamp: 2 },
      ] }, { ...model.options, maxRetries: 0, onPayload: payload => { generationPayload = payload } })
      assert(generationPayload, `${api} did not expose its converted generation payload`)
      const first = captures.length
      const result = await Promise.all([model.countPromptTokens(generationPayload), model.countPromptTokens(generationPayload)])
      assert.deepEqual(result, Array(2).fill({ source: 'api', systemPrompt: 2100, toolDefinitions: 2700 }))
      assert.equal(captures.length - first, api === 'openai-completions' ? 4 : 3)
      const requests = captures.slice(first).filter(request => request.pathname === endpoint)
      assert.equal(requests.length, 3)
      for (const request of requests) {
        assert.equal(request.headers[header], expectedAuth)
        assert(!JSON.stringify(request.body).includes(authorMessage), 'Counting included the manuscript conversation')
        const { user } = countShape(request.body)
        assert.equal(user.role, 'user')
        assert.equal(user.content ?? user.parts?.[0].text, '.')
      }
      const full = requests.map(request => countShape(request.body)).find(request => request.tools)
      assert(JSON.stringify(full.system).includes(systemText))
      const generation = countShape(captures[first - 1].body)
      assert.deepEqual(full.tools, api === 'openai-completions'
        ? generation.tools.map(item => ({ ...item.function, type: item.type })) : generation.tools)
    }

    const llama = await configure('llama-fixture', 'openai-completions', '/llama/v1')
    const legacy = await configure('legacy-fixture', 'openai-completions', '/legacy/v1')
    const missing = await configure('missing-fixture', 'openai-completions', '/missing/v1')
    const redirect = await configure('redirect-fixture', 'openai-completions', '/redirect/v1')
    let session = await application.ConversationSession.open(root, 'counts')
    const turn = async (model, requestId, memory) => {
      const input = await session.start(requestId, { content: authorMessage })
      const chunks = []
      await session.runTurn({ model, prompt: { text: `${systemText}\n<qings_memory/>`, skills: [] }, projectMemory: memory,
        input, tools: [{ ...tool, execute() { throw new Error('Unexpected tool execution') } }], onChunk: chunk => chunks.push(chunk) })
      session.finish('completed')
      const display = await session.load()
      const lastChunk = chunks.findLast(chunk => chunk.type === 'context_usage')
      assert.deepEqual(display.contextBreakdown, lastChunk.contextBreakdown)
      assert.equal(display.lastInputTokens, 5234)
      assert.equal(lastChunk.lastInputTokens, 5234)
      assert.equal(display.contextTokens, 5242)
      return display
    }
    const first = await turn(llama, 'first', 'MEMORY_ONE')
    assert.deepEqual(first.contextBreakdown, { source: 'api', systemPrompt: 2100, toolDefinitions: 2700 })
    const llamaCount = () => captures.filter(item => item.isCount && item.pathname.startsWith('/llama/'))
    assert.equal(llamaCount().length, 3)
    assert(llamaCount().every(item => item.pathname === '/llama/v1/chat/completions/input_tokens'))
    assert(llamaCount().some(item => JSON.stringify(item.body).includes('MEMORY_ONE')))
    await turn(llama, 'same', 'MEMORY_ONE')
    assert.equal(llamaCount().length, 3, 'Unchanged prompt was counted again')
    const changed = await turn(llama, 'changed', 'MEMORY_TWO')
    assert.equal(llamaCount().length, 6)
    assert.equal(changed.contextBreakdown.systemPrompt, 2120)
    application.releaseProjectConversations(root)
    session = await application.ConversationSession.open(root, 'counts')
    assert.deepEqual((await session.load()).contextBreakdown, changed.contextBreakdown)
    assert.deepEqual((await session.select(first.leafId)).contextBreakdown, first.contextBreakdown)
    const templated = await turn(legacy, 'legacy', 'MEMORY_ONE')
    assert.deepEqual(templated.contextBreakdown, first.contextBreakdown)
    assert.equal(captures.filter(item => item.pathname === '/legacy/apply-template').length, 3)
    assert.equal(captures.filter(item => item.pathname === '/legacy/tokenize').length, 3)
    for (const model of [missing, redirect]) {
      const display = await turn(model, `${model.model.provider}-run`, '无计数时继续生成')
      assert.equal(display.contextBreakdown.source, 'estimate')
      assert(display.contextBreakdown.systemPrompt > 0)
    }
    assert(!captures.some(request => request.pathname === '/redirect-target'), 'Counting followed a redirect')
    const slow = await configure('slow-fixture', 'openai-completions', '/slow/v1')
    const controller = new AbortController()
    const countStarted = new Promise(resolve => { slowCountStarted = resolve })
    const input = await session.start('slow', { content: authorMessage })
    let replyEnded
    const reply = new Promise(resolve => { replyEnded = resolve })
    const stopped = session.runTurn({ model: slow, prompt: { text: systemText, skills: [] }, projectMemory: '',
      input, tools: [], signal: controller.signal, onChunk: chunk => {
        if (chunk.type === 'session_event' && chunk.event.type === 'assistant_end') replyEnded()
      } })
    await Promise.all([reply, countStarted])
    await new Promise(resolve => setImmediate(resolve))
    controller.abort()
    let timedOut = false
    const deadline = setTimeout(() => { timedOut = true; server.closeAllConnections() }, 1000)
    try {
      await stopped
      assert.equal(timedOut, false, 'Stopping waited for the optional token request')
    } finally {
      clearTimeout(deadline)
      session.finish('stopped')
    }
    console.log('Verified provider count payloads, same-endpoint credentials, input/cache totals, prompt changes, branch reopening, and fallback without inference.')
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    const resolved = fs.realpathSync(root)
    assert.equal(path.dirname(resolved).toLowerCase(), fs.realpathSync(os.tmpdir()).toLowerCase())
    assert(path.basename(resolved).startsWith('qings-context-counting-'))
    fs.rmSync(resolved, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
