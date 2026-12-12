const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  const providerError = 'opencode API error (403): {"type":"FreeTierError","message":"OpenCode\'s free tier can only be used from within OpenCode"}'
  let mode, attempts, starts
  globalThis.__qingsErrorModel = await projectModelFixture(fixture.descriptor, () => {
    starts.push(Date.now())
    attempts++
    if (mode === 'recovered' && attempts === 3) return fixture.stream(fixture.assistant('恢复成功', { durationMs: 160 }))
    if (mode === 'no-usage') return fixture.stream(fixture.assistant('没有用量', { durationMs: 160, usage: { ...fixture.usage, output: 0 } }))
    const errorMessage = mode === '403' ? providerError : mode === 'secret' ? 'Invalid api_key=private-value' : mode === 'empty' ? '' : 'Connection error.'
    const content = ['connection', 'recovered', 'stopped'].includes(mode) ? '断流片段 ' + attempts : ''
    return fixture.stream(fixture.assistant(content, { ...(content ? {} : { content: [] }), stopReason: 'error', errorMessage }))
  })
  const entry = `export { chat, abortChat } from './src/main/llm/conversation/chat-run'; export { applyChunk } from './src/shared/chat-projection'; export { serializeAIError } from './src/main/llm/ai-error'; export { ConversationSession } from './src/main/llm/conversation/conversation-session'; export { projectPiSession } from './src/main/sessions/pi-session-projection'; export { initPromptLoader } from './src/main/llm/prompt-loader'; export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'; export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry';`
  const overrides = { '../models/model-resolver': `export const resolveClientConfig = async () => { if (globalThis.__qingSetupFailure) throw new Error('模型配置缺失'); return globalThis.__qingsErrorModel }` }
  const runtime = await loadPiFixture(entry, 'chat-errors', overrides)
  runtime.initPromptLoader(path.resolve(__dirname, '..'))
  runtime.initializeRuntimeConfiguration(path.resolve(__dirname, '../resources/ai'))
  runtime.initializeToolRegistryConfiguration(path.resolve(__dirname, '../resources/ai'))
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-chat-errors-'))
  const retryCards = messages => messages.filter(message => message.role === 'model_retry')
  const { SessionManager } = await import('@earendil-works/pi-coding-agent')
  try {
    for (const scenario of ['connection', 'recovered', 'stopped', 'no-usage', '403', 'secret', 'empty', 'nonstream', 'setup']) {
      mode = scenario; attempts = 0; starts = []
      globalThis.__qingSetupFailure = scenario === 'setup'
      const owner = await runtime.ConversationSession.open(root, scenario)
      let finish
      const ended = new Promise(resolve => { finish = resolve })
      const errors = [], events = [], preview = []
      const result = await runtime.chat(root, { sessionId: scenario, userMessageId: scenario, requestId: scenario,
        model: 'fixture', provider: 'fixture', systemPromptName: 'main-agent', stream: scenario !== 'nonstream', input: { content: '你好' } }, (channel, payload) => {
        if (channel === 'ai:chat-stream:chunk') {
          const { chunk } = payload
          runtime.applyChunk(preview, chunk)
          if ('error' in chunk) errors.push(chunk.message)
          if (chunk.type === 'session_event') {
            events.push(chunk.event)
            if (scenario === 'stopped' && chunk.event.type === 'model_retry' && chunk.event.message.status === 'running') {
              setImmediate(() => runtime.abortChat(scenario))
            }
          }
        }
        if (channel === 'ai:chat-stream:end') finish(payload)
      })
      const end = result.stream ? await ended : undefined
      const display = await owner.load()
      const projected = display.messages.filter(message => message.role === 'error')
      const retryUpdates = events.filter(event => event.type === 'model_retry').map(event => event.message)
      const reply = messages => messages.filter(message => message.role === 'assistant').map(message => message.content)
      assert.deepEqual(reply(preview), result.stream ? reply(display.messages) : [], `${scenario}: partial output differed from history`)
      const recovered = ['recovered', 'stopped', 'no-usage'].includes(scenario)
      assert.equal(projected.length, recovered ? 0 : 1, `${scenario}: duplicate/missing failure`)
      const expectedRate = scenario === 'recovered' ? 12.5 : undefined
      assert.equal(events.findLast(event => event.type === 'assistant_end')?.outputTokensPerSecond, expectedRate)
      assert.equal(display.outputTokensPerSecond, expectedRate)
      for (let i = 1; i < starts.length; i++) {
        assert(starts[i] - starts[i - 1] >= 740 * 2 ** (i - 1), 'Retry fired before the minimum backoff')
      }
      const retryProgress = retryUpdates.map(({ attempt, maxAttempts, status }) => [attempt, maxAttempts, status])
      const retried = ['recovered', 'connection', 'stopped'].includes(scenario)
      const finalRetryStatus = { recovered: 'success', connection: 'error', stopped: 'stopped' }[scenario]
      const count = { stopped: 1, recovered: 2, connection: 3 }[scenario]
      const expected = Array.from({ length: count ?? 0 }, (_, index) => [index + 1, 3, 'running'])
      if (count) expected.push([count, 3, finalRetryStatus])
      assert.deepEqual(retryProgress, expected)
      if (scenario === 'nonstream') {
        assert.deepEqual(retryCards(display.messages).map(({ attempt, status }) => [attempt, status]), [[3, 'error']])
      } else {
        assert.deepEqual(retryCards(display.messages), retried ? [retryUpdates.at(-1)] : [])
        assert.deepEqual(retryCards(preview), retryCards(display.messages), 'Live card differs from the saved timeline')
      }
      if (retried) {
        assert.equal(display.messages[1].role, 'model_retry', 'Retry should appear before the model response')
        const reopened = SessionManager.open(owner.manager.getSessionFile())
        assert.deepEqual(retryCards(runtime.projectPiSession(reopened, scenario, root).messages),
          retryCards(display.messages), 'Retry card did not survive reopen')
      }
      if (scenario === 'recovered') {
        assert.equal(attempts, 3)
        assert.equal(end.status, 'completed')
        assert.equal(errors.length, 0)
        assert.deepEqual(reply(preview), ['恢复成功'])
        continue
      }
      if (scenario === 'stopped' || scenario === 'no-usage') {
        assert.equal(attempts, 1)
        assert.equal(end.status, scenario === 'stopped' ? 'stopped' : 'completed')
        assert.equal(errors.length, 0)
        continue
      }
      assert.equal(display.runStatus, 'failed')
      const live = result.stream ? errors[0] : result.error.message
      assert.equal(result.stream ? errors.length : 1, 1)
      assert.equal(projected[0].message, live, `${scenario}: live/history mismatch`)
      if (scenario === '403') assert.ok(live.includes(providerError))
      if (scenario === 'connection') {
        assert.equal(attempts, 4, 'Retry was disabled instead of fixing projection')
        assert.deepEqual(reply(preview), ['断流片段 4'])
        assert.equal(owner.manager.getBranch().filter(e => e.type === 'message' && e.message.role === 'assistant' && e.message.stopReason === 'error').length, 4, 'Native retry evidence was deleted')
        assert.ok(live.includes('Connection error.'))
        assert.equal((await owner.load()).messages.filter(m => m.role === 'error').length, 1)
        const recovered = await loadPiFixture(entry, 'chat-errors-reopen', overrides)
        const reopened = await recovered.ConversationSession.open(root, scenario)
        assert.deepEqual((await reopened.load()).messages.filter(m => m.role === 'error'), projected)
      }
      if (scenario === 'secret') { assert.ok(!live.includes('private-value')); assert.ok(live.includes('[REDACTED]')) }
      if (scenario === '403' || scenario === 'secret') {
        const diagnostic = runtime.serializeAIError(new Error(scenario === '403' ? providerError : 'Invalid api_key=private-value'))
        assert.equal(live, 'AI 回复失败：' + diagnostic.message, 'Live chat changed the shared diagnostic')
        if (scenario === '403') { assert.equal(diagnostic.type, 'auth'); assert.equal(diagnostic.statusCode, 403) }
      }
      if (scenario === 'empty') assert.equal(live, 'AI 回复失败')
      if (scenario === 'setup') assert.ok(live.includes('模型配置缺失'))
      assert.ok(!live.includes('请查看日志'))
      assert.ok(!live.includes('at runPiSession'))
    }
    const interrupted = SessionManager.inMemory(root)
    interrupted.appendMessage({ role: 'user', content: 'testing an interrupted retry', timestamp: 1 })
    interrupted.appendCustomEntry('qings.model_retry', { id: 'pending', role: 'model_retry', timestamp: 1, attempt: 1, maxAttempts: 2, status: 'running' })
    assert.equal(retryCards(runtime.projectPiSession(interrupted, 'interrupted', root).messages)[0].status, 'interrupted')
    assert.equal(retryCards(runtime.projectPiSession(interrupted, 'interrupted', root, true).messages)[0].status, 'running')
    console.log('Verified chat errors, retry timeline and cancellation, discarded partial responses, per-request output rate, diagnostics, and JSONL reopen.')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    delete globalThis.__qingsErrorModel
    delete globalThis.__qingSetupFailure
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
