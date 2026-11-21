const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  const providerError = 'opencode API error (403): {"type":"FreeTierError","message":"OpenCode\'s free tier can only be used from within OpenCode"}'
  let mode, attempts
  globalThis.__qingsErrorModel = await projectModelFixture(fixture.descriptor, () => {
    attempts++
    if (mode === 'recovered' && attempts === 3) return fixture.stream(fixture.assistant('恢复成功'))
    const errorMessage = mode === '403' ? providerError : mode === 'secret' ? 'Invalid api_key=private-value' : mode === 'empty' ? '' : 'Connection error.'
    return fixture.stream(fixture.assistant('', { content: [], stopReason: 'error', errorMessage }))
  })
  const entry = `export { chat } from './src/main/llm/conversation/chat-run'; export { serializeAIError } from './src/main/llm/ai-error'; export { ConversationSession } from './src/main/llm/conversation/conversation-session'; export { initPromptLoader } from './src/main/llm/prompt-loader'; export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'; export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry';`
  const overrides = { '../models/model-resolver': `export const resolveClientConfig = async () => { if (globalThis.__qingSetupFailure) throw new Error('模型配置缺失'); return globalThis.__qingsErrorModel }` }
  const runtime = await loadPiFixture(entry, 'chat-errors', overrides)
  runtime.initPromptLoader(path.resolve(__dirname, '..'))
  runtime.initializeRuntimeConfiguration(path.resolve(__dirname, '../resources/ai'))
  runtime.initializeToolRegistryConfiguration(path.resolve(__dirname, '../resources/ai'))
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-chat-errors-'))
  const owners = []
  try {
    for (const scenario of ['connection', 'recovered', '403', 'secret', 'empty', 'nonstream', 'setup']) {
      mode = scenario; attempts = 0
      globalThis.__qingSetupFailure = scenario === 'setup'
      const owner = await runtime.ConversationSession.open(root, scenario)
      owners.push(owner)
      let finish
      const ended = new Promise(resolve => { finish = resolve })
      const errors = []
      const result = await runtime.chat(root, { sessionId: scenario, userMessageId: scenario, requestId: scenario,
        model: 'fixture', provider: 'fixture', systemPromptName: 'main-agent', stream: scenario !== 'nonstream', input: { content: '你好' } }, (channel, payload) => {
        if (channel === 'ai:chat-stream:chunk' && 'error' in payload.chunk) errors.push(payload.chunk.message)
        if (channel === 'ai:chat-stream:end') finish(payload)
      })
      const end = result.stream ? await ended : undefined
      const display = await owner.load()
      const projected = display.messages.filter(message => message.role === 'error')
      assert.equal(projected.length, scenario === 'recovered' ? 0 : 1, `${scenario}: duplicate/missing failure`)
      if (scenario === 'recovered') {
        assert.equal(attempts, 3)
        assert.equal(end.status, 'completed')
        assert.equal(errors.length, 0)
        continue
      }
      assert.equal(display.runStatus, 'failed')
      const live = result.stream ? errors[0] : result.error.message
      assert.equal(result.stream ? errors.length : 1, 1)
      assert.equal(projected[0].message, live, `${scenario}: live/history mismatch`)
      if (scenario === '403') assert.ok(live.includes(providerError))
      if (scenario === 'connection') {
        assert.equal(attempts, 3, 'Retry was disabled instead of fixing projection')
        assert.equal(owner.manager.getBranch().filter(e => e.type === 'message' && e.message.role === 'assistant' && e.message.stopReason === 'error').length, 3, 'Native retry evidence was deleted')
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
    console.log('Verified detailed chat errors, three-attempt retry exhaustion, retry recovery, 403 diagnostics, redaction, fallback, setup/non-stream failures and JSONL reopen.')
  } finally {
    for (const owner of owners) owner.releaseRuntime()
    fs.rmSync(root, { recursive: true, force: true })
    delete globalThis.__qingsErrorModel
    delete globalThis.__qingSetupFailure
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
