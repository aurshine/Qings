const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createRequire } = require('node:module')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

// Verify the production result and stop boundaries against the pinned Pi runtime.
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

async function main() {
  for (const name of ['pi-agent-core', 'pi-coding-agent', 'pi-ai']) {
    const manifest = path.resolve(__dirname, `../node_modules/@earendil-works/${name}/package.json`)
    assert.equal(JSON.parse(fs.readFileSync(manifest, 'utf8')).version, '1.3.0', 'Re-audit the boundary before upgrading Pi')
  }
  const cliRequire = createRequire(path.resolve(__dirname, '../node_modules/@earendil-works/pi-coding-agent/dist/index.js'))
  for (const name of ['pi-agent-core']) {
    const installed = cliRequire.resolve('@earendil-works/' + name + '/package.json')
    assert.equal(JSON.parse(fs.readFileSync(installed, 'utf8')).version, '1.3.0', 'Re-audit the SDK dependency boundary before upgrading Pi')
  }
  const { SessionManager } = await import('@earendil-works/pi-coding-agent')
  const runtime = await loadPiFixture("export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime'; export { projectToolResult, toolSuccess } from './src/main/llm/tools/common/tool-result'; export { readRecordedToolText } from './src/main/sessions/pi-session-projection';", 'tool-boundary')
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-tool-boundary-'))
  const input = { role: 'user', content: 'boundary', timestamp: Date.now() }
  const readBody = 'raw\r\n"quote"\\tail' + '正文'.repeat(5000)
  const parameters = { type: 'object', properties: {
    offset: { type: 'integer', minimum: 1, description: 'Use a one-based line number.' },
    content: { type: 'string' },
  }, required: ['offset'], additionalProperties: false }
  try {
    for (const scenario of ['success', 'unknown', 'unavailable', 'invalid', 'malformed', 'exception', 'truncated', 'blocked']) {
      const id = `call-${scenario}`
      const name = scenario === 'unknown' ? 'missing' : 'read'
      const events = [], requests = []
      let executes = 0, before = 0, after = 0, session, disposed = false
      const manager = SessionManager.create(root, path.join(root, scenario))
      const model = await projectModelFixture(fixture.descriptor, context => {
        requests.push(structuredClone(context))
        return fixture.stream(requests.length === 1
          ? fixture.assistant('', { stopReason: scenario === 'truncated' ? 'length' : 'toolUse', content: [{
            type: 'toolCall', id, name,
            arguments: scenario === 'invalid' ? { offset: 0, content: 'payload-only'.repeat(4096) } : { offset: 1 },
            ...(scenario === 'malformed' ? { argumentsError: 'Unexpected token\n\nReceived arguments:\nmalformed-payload-only' } : {}),
          }] })
          : fixture.assistant('handled'))
      })
      const tools = [{ name: 'read', label: 'read', description: 'boundary fixture', parameters,
        execute: async () => {
          executes++
          if (scenario === 'exception') throw new Error([
            `fixture execution failed: ${path.join(root, '.llm.yaml')}`,
            `private session: '${path.join(root, 'pi', 'sessions', 'private session.jsonl')}'`,
            `manuscript: ${root.replaceAll('\\', '/')}/vfs/fiction/chapter.md`,
            'no changes committed',
            'api_key=sk-fixture1234567890',
            'Authorization: Bearer credential-value',
          ].join('\n'))
          return runtime.projectToolResult(runtime.toolSuccess('read', id, { items: [{ kind: 'file', path: '/fiction/test.md', pagination: { offset: 1, limit: 2, total: 1, reached_end: true }, text: readBody }] }))
        } }]
      try {
        await runtime.runPiSession(model, '', input, scenario === 'unavailable' ? [] : tools, event => {
          if (event.type === 'tool_execution_end') events.push(structuredClone(event))
        }, undefined, { cwd: root, sessionManager: manager, onSession: value => {
          session = value
          const dispose = session.dispose.bind(session)
          session.dispose = () => { disposed = true; dispose() }
          const beforeHook = session.agent.beforeToolCall, afterHook = session.agent.afterToolCall
          session.agent.beforeToolCall = async (...args) => {
            before++
            if (scenario === 'blocked') return { block: true, reason: 'fixture permission denied' }
            return beforeHook?.(...args)
          }
          session.agent.afterToolCall = async (...args) => { after++; return afterHook?.(...args) }

        } })
        assert.equal(disposed, true, 'Completed Pi runtime retained its listeners')
        assert.equal(requests.length, 2)
        assert.equal(executes, ['success', 'exception'].includes(scenario) ? 1 : 0)
        assert.equal(before, ['success', 'exception', 'blocked'].includes(scenario) ? 1 : 0)
        assert.equal(after, ['success', 'exception'].includes(scenario) ? 1 : 0)
        const event = events[0]
        assert.equal(events.length, 1)
        const native = session.messages.find(message => message.role === 'toolResult')
        const request = requests[1].messages.find(message => message.role === 'toolResult')
        const reopened = SessionManager.open(manager.getSessionFile()).getEntries().find(entry => entry.type === 'message' && entry.message.role === 'toolResult').message
        for (const message of [native, request, reopened]) {
          assert.equal(message.toolCallId, id)
          assert.equal(message.toolName, name)
          assert.equal(message.isError, scenario !== 'success')
          assert.deepEqual(message.content, event.result.content)
          assert.equal(message.durationMs, event.durationMs, 'The boundary must preserve native execution timing')
        }
        if (executes) assert.ok(Number.isInteger(event.durationMs) && event.durationMs >= 0)
        else assert.equal(event.durationMs, undefined, 'Calls rejected before execution must have no duration')
        assert.deepEqual(reopened.details, event.result.details)
        assert.equal(event.result.details.receipt.ok, !event.isError)
        assert.equal(event.result.details.receipt.tool_id, id)
        assert.equal(event.result.details.receipt.tool_name, name)
        if (scenario === 'exception') {
          assert.equal(JSON.stringify(reopened).includes(root), false)
          assert.doesNotMatch(event.result.details.receipt.data, /\.llm\.yaml|private session\.jsonl|vfs[/\\]fiction/)
          assert.match(event.result.details.receipt.data, /manuscript: \/fiction\/chapter\.md/)
          assert.match(event.result.details.receipt.data, /no changes committed/)
          assert.equal(JSON.stringify(reopened).includes('sk-fixture1234567890'), false)
          assert.equal(JSON.stringify(reopened).includes('credential-value'), false)
        }
        assert.equal(JSON.stringify(request.content).includes('receipt'), false, 'details leaked into model content')
        if (scenario === 'success') {
          assert.equal(request.content[0].text, '<qings_read>\n<resource path="/fiction/test.md" offset="1" limit="2" total="1" reached_end="true">\n' + readBody + '\n</resource>\n</qings_read>')
          assert.equal(reopened.details.display.items[0].text_preview, readBody.slice(0, 8000), 'Pi must preserve the initial structured preview')
          const reopenedSession = SessionManager.open(manager.getSessionFile())
          assert.deepEqual(runtime.readRecordedToolText(reopenedSession, id, 0, 8000), { text: readBody.slice(8000), nextOffset: null })
          assert.equal(runtime.readRecordedToolText(reopenedSession, id, 1, 0), null)
          assert.equal(runtime.readRecordedToolText(reopenedSession, id, 0, -1), null)
          const user = reopenedSession.getBranch().find(entry => entry.type === 'message' && entry.message.role === 'user')
          reopenedSession.branch(user.id)
          assert.equal(runtime.readRecordedToolText(reopenedSession, id, 0, 0), null, 'Details are limited to the selected branch')
        }
        if (scenario !== 'success') assert.match(request.content[0].text, /建议：/)
        if (scenario === 'unknown') assert.match(request.content[0].text, /does not exist.*Supported tools: read/)
        if (scenario === 'unavailable') assert.match(request.content[0].text, /^<tool_not_found tool_name="read" code="TOOL_NOT_FOUND" error="true">.*Supported tools: \./)
        if (scenario === 'invalid') {
          assert.match(request.content[0].text, /INVALID_ARGUMENTS[\s\S]*offset[\s\S]*本次调用未执行[\s\S]*Use a one-based line number/)
          assert.doesNotMatch(JSON.stringify(reopened), /payload-only/)
        }
        if (scenario === 'malformed') {
          assert.match(request.content[0].text, /INVALID_ARGUMENTS[\s\S]*JSON[\s\S]*本次调用未执行/)
          assert.doesNotMatch(JSON.stringify(reopened), /malformed-payload-only/)
        }
        if (scenario === 'truncated') assert.match(request.content[0].text, /not executed.*output token limit/)
        if (scenario === 'blocked') assert.match(request.content[0].text, /permission denied/)
      } finally { if (!disposed) session?.dispose() }
    }

    // Exercise production admission and independent execution signals with controlled gates.
    for (const scenario of ['before-start', 'sequential', 'parallel', 'parallel-failure']) {
      const parallel = scenario.startsWith('parallel')
      const stopped = new AbortController(), gate = deferred(), ready = deferred()
      const starts = [], ends = [], events = []
      let requests = 0
      const model = await projectModelFixture(fixture.descriptor, () => {
        requests++
        return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: ['first', 'second'].map(id => ({ type: 'toolCall', id, name: 'read', arguments: { offset: 1 } })) }))
      })
      const tools = [{ name: 'read', label: 'read', description: 'stop gate', parameters,
        ...(parallel ? {} : { executionMode: 'sequential' }),
        execute: async (id, args, executionSignal) => {
          starts.push(id)
          if (!parallel || starts.length === 2) ready.resolve()
          await gate.promise
          assert.equal(executionSignal.aborted, false, 'Turn stop reached an admitted tool')
          ends.push(id)
          if (scenario === 'parallel-failure' && id === 'second') throw new Error('started tool failed normally')
          return { content: [{ type: 'text', text: `finished ${id}` }], details: {} }
        } }]
      const manager = SessionManager.create(root, path.join(root, scenario))
      const run = runtime.runPiSession(model, '', input, tools, event => {
        events.push(structuredClone(event))
        if (scenario === 'before-start' && event.type === 'tool_execution_start') {
          stopped.abort(); ready.resolve()
        }
      }, stopped.signal, { cwd: root, sessionManager: manager })
      try {
        await ready.promise
        stopped.abort()
        assert.deepEqual(starts, scenario === 'before-start' ? [] : parallel ? ['first', 'second'] : ['first'])
        gate.resolve()
        const result = await run
        assert.deepEqual(ends, starts)
        assert.equal(requests, 1, 'A new model request began after stop')
        assert.equal(result.toolCallsExecuted, starts.length)
        assert.equal(result.usage.usage.totalTokens, 12, 'Usage was lost while stopping')
        const results = result.messages.filter(message => message.role === 'toolResult')
        const persisted = SessionManager.open(manager.getSessionFile()).getEntries().filter(entry => entry.type === 'message' && entry.message.role === 'toolResult').map(entry => entry.message)
        assert.deepEqual(persisted, JSON.parse(JSON.stringify(results)))
        for (const id of starts) {
          const message = results.find(message => message.toolCallId === id)
          const failed = scenario === 'parallel-failure' && id === 'second'
          assert.equal(message.isError, failed)
          if (failed) {
            assert.match(message.details.receipt.data, /^started tool failed normally\n建议：/)
            assert.doesNotMatch(message.details.receipt.data, /本次调用未执行/)
          }
          else assert.equal(message.content[0].text, `finished ${id}`)
        }
        assert.ok(events.some(event => event.type === 'tool_execution_start'))
        if (scenario === 'before-start') assert.ok(results.every(message => message.isError), 'Nonexecuted calls were marked successful')
      } finally { gate.resolve(); await run }
    }
    console.log('Verified Pi 1.3.0 error causes, recovery and native timing across events/model/native JSONL; gated pre-start, sequential and parallel stop admission.')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

const watchdog = setTimeout(() => { console.error('Tool boundary verification did not settle'); process.exit(1) }, 30000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(watchdog))
