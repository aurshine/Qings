const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createServer } = require('node:http')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const runtime = await loadPiFixture(`
    export { chat, abortChat, releaseProjectConversations } from './src/main/llm/conversation';
    export { ConversationSession } from './src/main/llm/conversation/conversation-session';
    export { setApiKey } from './src/main/desktop/secretStore';
    export { updateModelConfig } from './src/main/project/model-config-store';
    export { patchAISettings } from './src/main/project/ai-settings-store';
    export { getProjectVfs } from './src/main/project/project-vfs';
    export { initPromptLoader } from './src/main/llm/prompt-loader';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
    export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry';
    export { applyChunk } from './src/shared/chat-projection';
  `, 'subagents')
  const { validateToolArguments } = await import('@earendil-works/pi-ai')
  const ai = path.resolve(__dirname, '../resources/ai')
  runtime.initPromptLoader(path.resolve(__dirname, '..'))
  runtime.initializeRuntimeConfiguration(ai)
  runtime.initializeToolRegistryConfiguration(ai)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-readonly-subagent-'))
  const chapterPath = '/fiction/chapter.md'
  const chapter = '现场留有蓝色便笺。\n'.repeat(1000) + '页尾署名'
  const task = id => `核对 ${chapterPath} 的署名并给出处（${id}）。`
  const report = '证据报告。'.repeat(900) + '\n报告结尾'
  const stage = '已读取正文，等候模型核对。'
  const calls = []
  const childBegan = Promise.withResolvers()
  const releaseChild = Promise.withResolvers()
  let mode = 'success'
  const toolCall = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const bytes of request) raw += bytes
    if (request.url !== '/v1/chat/completions') { response.writeHead(404); response.end(); return }
    const body = JSON.parse(raw)
    const main = body.messages.some(message => message.role === 'system' && String(message.content).includes('Qings'))
    const results = body.messages.filter(message => message.role === 'tool')
    calls.push({ body, main, results, time: Date.now() })

    let text = ''
    let tools = []
    if (main) {
      if (results.some(result => result.tool_call_id === `call_delegate_${mode}`)) text = '主会话已收到报告'
      else tools = [toolCall(`call_delegate_${mode}`, 'subagent', { task: task(mode) })]
    } else if (mode === 'stop') {
      childBegan.resolve()
      await releaseChild.promise
      text = '停止后返回的已开始任务报告'
    } else if (mode === 'isolated') {
      text = '新任务报告'
    } else if (mode === 'recover' && body.model === 'main') {
      const attempt = calls.filter(call => !call.main && call.body.model === 'main').length
      if (attempt < 3) {
        response.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '2' })
        response.end(JSON.stringify({ error: { message: 'Rate limited' } }))
        return
      }
      text = report
    } else if (mode === 'fallback' || mode === 'recover') {
      if (body.model === 'main') text = report
      else {
        response.writeHead(403, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'Fixture candidate unavailable' } }))
        return
      }
    } else if (body.model === 'first' && !results.length) {
      text = stage
      tools = [toolCall('call_child_read', 'read', { requests: [{ path: chapterPath, limit: -1 }, { path: '/memory/memory.md' }] })]
      if (mode === 'success') tools.push(
        toolCall('call_child_write', 'write', { mode: 'overwrite', path: chapterPath, content: '未经授权的写入' }),
        toolCall('call_child_search', 'search', { path: '/fiction', query: '页尾署名' }),
        toolCall('call_child_search_memory', 'search', { path: '/memory', query: '署名' }),
        toolCall('call_child_delegate', 'subagent', { task: '递归委派' }),
      )
    } else if (body.model === 'first' || mode === 'failure') {
      response.writeHead(mode === 'failure' ? 403 : 503, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Fixture service unavailable' } }))
      return
    } else {
      text = report
    }

    const envelope = { id: `fixture-${calls.length}`, object: 'chat.completion.chunk', model: body.model, created: 1 }
    const send = (delta, finish_reason, usage) => response.write(`data: ${JSON.stringify({ ...envelope, choices: [{ index: 0, delta, finish_reason }], usage })}\n\n`)
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    if (text) send({ content: text }, null)
    if (tools.length) send({ tool_calls: tools.map((tool, index) => ({ ...tool, index })) }, null)
    send({}, tools.length ? 'tool_calls' : 'stop', { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 })
    response.end('data: [DONE]\n\n')
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
    const selectedModels = { 'main-fixture': ['main'], 'aux-fixture': ['first', 'second'] }
    for (const [provider, ids] of Object.entries(selectedModels)) {
      await runtime.updateModelConfig(root, provider, { api: 'openai-completions', baseUrl, models: ids.map(id => id === 'main' ? { id } : { id, thinkingLevelMap: { low: 'low', high: 'high' } }) })
      assert.equal(runtime.setApiKey(provider, 'fixture-key', root, baseUrl).ok, true)
    }
    runtime.patchAISettings(root, { defaultProvider: 'main-fixture', defaultModel: 'main', selectedModels,
      auxiliaryTasks: { subagent: { independent: true, models: ['first', 'second'].map(model =>
        ({ provider: 'aux-fixture', model, effort: model === 'first' ? 'low' : 'high' })) } } })
    const pool = await runtime.getProjectVfs(root)
    await pool.transaction('/fiction', async tx => {
      await tx.declare(chapterPath, 'file')
      await tx.edit(chapterPath, chapter)
    })

    const start = async (id, sessionId = 'review') => {
      mode = id
      calls.length = 0
      const done = Promise.withResolvers()
      const live = [], usage = [], modelUpdates = []
      const started = await runtime.chat(root, { provider: 'main-fixture', model: 'main', sessionId, stream: true,
        userMessageId: id, requestId: id, input: { content: '主会话私有文本 ' + id } }, (channel, payload) => {
        if (channel === 'ai:chat-stream:end') done.resolve(payload)
        if (channel === 'ai:chat-stream:chunk') {
          runtime.applyChunk(live, payload.chunk)
          if (payload.chunk.event?.type === 'subagent_model') modelUpdates.push(payload.chunk.event.model.model)
        }
      }, (_id, report, model) => usage.push({ ...model, tokens: report.usage.totalTokens }))
      assert.equal(started.stream, true, JSON.stringify(started))
      return { ended: done.promise, live, usage, modelUpdates }
    }
    const assertTaskOnly = (body, id) => {
      assert.deepEqual(body.messages.filter(message => message.role !== 'system').map(message => [message.role, message.content]),
        [['user', [{ type: 'text', text: task(id) }]]])
      assert.ok(body.messages.filter(message => message.role === 'system').every(message => !message.content), 'Child received a system prompt')
      assert.deepEqual(body.tools.map(tool => tool.function.name), ['read', 'search'])
    }

    const success = await start('success')
    assert.equal((await success.ended).status, 'completed')
    assert.deepEqual(calls.map(call => call.body.model), ['main', 'first', 'first', 'first', 'second', 'main'])
    assertTaskOnly(calls[1].body, 'success')
    assert.equal(calls[1].body.reasoning_effort, 'low')
    assert.equal(calls[4].body.reasoning_effort, 'high')
    const declaration = calls[0].body.tools.find(tool => tool.function.name === 'subagent').function
    assert.deepEqual(Object.keys(declaration.parameters.properties), ['task'])
    assert.throws(() => validateToolArguments(declaration, { id: 'legacy', name: 'subagent', arguments: { agent: 'old-role', task: '核查' } }))
    const childResults = calls[2].results
    assert.deepEqual(calls[3].results, childResults)
    assert.deepEqual(calls[4].results, childResults, 'Failover discarded completed tool results')
    const readResult = childResults.find(result => result.tool_call_id === 'call_child_read')
    assert.match(readResult.content, /蓝色便笺.*页尾署名/s)
    assert.match(readResult.content, /\/memory\/memory\.md.*当前 Agent 无权访问/s)
    const searchResult = childResults.find(result => result.tool_call_id === 'call_child_search')
    assert.match(searchResult.content, /<qings_search\b[^>]*>[\s\S]*\/fiction\/chapter\.md[\s\S]*页尾署名/)
    const memorySearch = childResults.find(result => result.tool_call_id === 'call_child_search_memory')
    assert.match(memorySearch.content, /当前 Agent 无权访问/)
    for (const name of ['write', 'delegate']) {
      assert.match(childResults.find(result => result.tool_call_id === 'call_child_' + name).content, /tool_not_found/)
    }
    assert.equal(fs.readFileSync(path.join(root, 'vfs/fiction/chapter.md'), 'utf8'), chapter)
    assert.match(calls.at(-1).results[0].content, /<qings_report>.*报告结尾<\/qings_report>/s)
    assert.deepEqual(success.modelUpdates, ['first', 'second'])
    assert.deepEqual(success.usage, [{ provider: 'main-fixture', model: 'main', tokens: 24 },
      { provider: 'aux-fixture', model: 'first', tokens: 12 }, { provider: 'aux-fixture', model: 'second', tokens: 12 }])

    const isolated = await start('isolated')
    assert.equal((await isolated.ended).status, 'completed')
    assertTaskOnly(calls.find(call => !call.main).body, 'isolated')
    runtime.releaseProjectConversations(root)
    const reopened = await runtime.ConversationSession.open(root, 'review')
    const snapshot = await reopened.load()
    const saved = snapshot.messages.find(message => message.role === 'tool' && message.toolCallId === 'call_delegate_success')
    const live = success.live.find(message => message.role === 'tool' && message.toolCallId === saved.toolCallId)
    for (const key of ['status', 'displayDetails', 'output', 'subagentModel', 'subagentSteps']) assert.deepEqual(saved[key], live[key], key)
    assert.deepEqual(saved.subagentModel, { provider: 'aux-fixture', model: 'second' })
    assert.equal(JSON.parse(saved.displayDetails).report, report)
    assert.equal(saved.subagentSteps.find(step => step.role === 'assistant').content, stage)
    assert.deepEqual(reopened.readToolText(saved.toolCallId, 0, 8000, 'call_child_read'), { text: chapter.slice(8000, 16000), nextOffset: null })
    assert.equal(reopened.readToolText(saved.toolCallId, 1, 0, 'call_child_read'), null)
    await reopened.fork(snapshot.messages.find(message => message.role === 'user').id)
    assert.equal(reopened.readToolText(saved.toolCallId, 0, 8000, 'call_child_read'), null)

    const fallback = await start('fallback', 'fallback-review')
    assert.equal((await fallback.ended).status, 'completed')
    assert.deepEqual(calls.filter(call => !call.main).map(call => call.body.model), ['first', 'second', 'main'])
    const fallbackCard = fallback.live.find(message => message.role === 'tool')
    assert.equal(fallbackCard.status, 'success')
    assert.deepEqual(fallbackCard.subagentModel, { provider: 'main-fixture', model: 'main' })
    const fallbackOwner = await runtime.ConversationSession.open(root, 'fallback-review')
    assert.deepEqual((await fallbackOwner.load()).messages.find(message => message.role === 'tool').subagentModel, fallbackCard.subagentModel)

    const recover = await start('recover', 'recover-review')
    assert.equal((await recover.ended).status, 'completed')
    const attempts = calls.filter(call => !call.main && call.body.model === 'main')
    assert.equal(attempts.length, 3)
    assert(attempts[1].time - attempts[0].time >= 1990, 'Ignored Retry-After')
    assert(attempts[2].time - attempts[1].time >= 1990, 'Repeated rate limit ignored')
    assert.equal(recover.live.find(message => message.role === 'tool').status, 'success')

    const failure = await start('failure', 'failed-review')
    assert.equal((await failure.ended).status, 'completed')
    const failed = failure.live.find(message => message.role === 'tool')
    assert.equal(failed.status, 'error')
    assert.equal(failed.subagentModel, undefined, 'Failed delegation must clear the running model')
    assert.match(failed.error, /Fixture service unavailable[\s\S]*阶段报告：[\s\S]*已读取正文/)
    const failedOwner = await runtime.ConversationSession.open(root, 'failed-review')
    const savedFailure = (await failedOwner.load()).messages.find(message => message.role === 'tool')
    assert.equal(savedFailure.error, failed.error)
    assert.equal(savedFailure.subagentModel, undefined, 'Failed delegation must not record a report model')

    const stopped = await start('stop', 'stopped-review')
    await childBegan.promise
    let settled = false
    const stop = runtime.abortChat('stop').then(usage => { settled = true; return usage })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(settled, false, 'Stop returned before the admitted child completed')
    releaseChild.resolve()
    const stopEnd = await stopped.ended
    assert.equal(stopEnd.status, 'stopped')
    assert.deepEqual(await stop, stopEnd.usage)
    assert.deepEqual(calls.map(call => call.main), [true, false], 'Parent continued after stop')
    const stoppedOwner = await runtime.ConversationSession.open(root, 'stopped-review')
    const stoppedCard = (await stoppedOwner.load()).messages.find(message => message.role === 'tool')
    assert.equal(JSON.parse(stoppedCard.displayDetails).report, '停止后返回的已开始任务报告')
    console.log('Verified task-only subagents over loopback: no system prompt, read-only access, independent turns, failover, usage, report replay, branch-scoped reads and awaited stop.')
  } finally {
    releaseChild.resolve()
    await new Promise(resolve => server.close(resolve))
    runtime.releaseProjectConversations(root)
    fs.rmSync(root, { recursive: true, force: true })
  }
}

const watchdog = setTimeout(() => { console.error('Subagent verification did not settle'); process.exit(1) }, 30000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(watchdog))
