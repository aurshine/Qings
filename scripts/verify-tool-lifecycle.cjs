const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

async function main() {
  const runtime = await loadPiFixture(`
    export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
    export { createProjectTools, initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry';
    export { withProjectCommitQueue } from './src/main/project/project-commit';
    export { getProjectVfs } from './src/main/project/project-vfs';
    export { beginTurnChanges, readTurnChanges } from './src/main/project/turn-change-store';
    export { sessionEventForDisplay } from './src/main/llm/conversation/stream-events';
    export { projectPiSession } from './src/main/sessions/pi-session-projection';
    export { applyChunk } from './src/shared/chat-projection';
  `, 'tool-lifecycle')
  runtime.initializeRuntimeConfiguration(path.resolve('resources/ai'))
  runtime.initializeToolRegistryConfiguration(path.resolve('resources/ai'))
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  const { SessionManager } = await import('@earendil-works/pi-coding-agent')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-tool-lifecycle-'))
  try {
    for (const scenario of ['queued', 'queued-failure', 'notify', 'notify-failure', 'result']) {
      const raw = '\uFEFF雨夜。\r\n伤口在左手。\r\n'
      const pool = await runtime.getProjectVfs(root)
      await pool.transaction('/fiction', async tx => {
        if (!await tx.exist('/fiction/chapter.md')) {
          await tx.declare('/fiction/chapter.md', 'file')
          await tx.declare('/fiction/unstarted.md', 'file')
        }
        await tx.edit('/fiction/chapter.md', raw)
      })
      const turn = runtime.beginTurnChanges(root, scenario)
      const stop = new AbortController(), entered = deferred(), release = deferred()
      let requests = 0, persistedUsage = 0
      const notifications = [], live = []
      const queued = scenario.startsWith('queued')
      const held = queued ? runtime.withProjectCommitQueue(root, () => release.promise) : Promise.resolve()
      const tools = runtime.createProjectTools({ rootPath: root, onFilesCommitted: turn.record, resourceAccess: { workspace: 'write' },
        sendResourceChanged: change => {
          notifications.push(change)
          if (scenario.startsWith('notify')) stop.abort()
          if (scenario === 'notify-failure') throw new Error('修改已经保存，但资源通知失败')
        },
      })
      if (scenario === 'result') {
        const noChange = await tools.find(tool => tool.name === 'write').execute('no-change', { mode: 'append', path: '/fiction/chapter.md', content: '' })
        assert.equal(noChange.details.display.changed, false)
        assert.equal(notifications.length, 0, 'An empty append must not report a committed change')
      }
      const edit = tools.find(tool => tool.name === 'edit')
      const execute = edit.execute
      edit.execute = (...args) => {
        const job = execute(...args) // Enters the real service and its queued commit before signaling readiness.
        entered.resolve()
        return job
      }
      const model = await projectModelFixture(fixture.descriptor, () => {
        requests++
        return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
          { type: 'toolCall', id: 'started', name: 'edit', arguments: { path: '/fiction/chapter.md', old_text: scenario === 'queued-failure' ? '不存在' : '左手', new_text: '右手' } },
          { type: 'toolCall', id: 'unstarted', name: 'write', arguments: { mode: 'overwrite', path: '/fiction/unstarted.md', content: 'unstarted' } },
        ] }))
      })
      const manager = SessionManager.create(root, path.join(root, 'sessions', scenario))
      const run = runtime.runPiSession(model, '', { role: 'user', content: '核对并修改伤口位置', timestamp: Date.now() }, tools, event => {
        const chunk = runtime.sessionEventForDisplay(event)
        if (chunk) runtime.applyChunk(live, chunk)
        if (scenario === 'result' && event.type === 'tool_execution_end') stop.abort()
      }, stop.signal, { cwd: root, sessionManager: manager, onUsage: () => { persistedUsage++ } })
      try {
        await entered.promise
        if (queued) stop.abort()
        release.resolve()
        const result = await run
        await held
        turn.finish('stopped')
        assert.equal(requests, 1)
        assert.equal(result.toolCallsExecuted, 1)
        assert.equal(persistedUsage, 1)
        assert.equal(result.usage.usage.totalTokens, 12)
        const receipt = result.messages.find(message => message.role === 'toolResult' && message.toolCallId === 'started')
        assert.equal(receipt.isError, scenario === 'queued-failure')
        assert.equal(receipt.details.receipt.ok, !receipt.isError)
        const set = runtime.readTurnChanges(root, scenario)
        const committed = scenario !== 'queued-failure'
        if (committed) {
          assert.equal(receipt.details.display.changed, true, 'A successful edit needs a confirmed change marker')
          assert.equal(set.status, 'stopped')
          assert.deepEqual(set.files, [{ path: '/fiction/chapter.md', before: raw, after: raw.replace('左手', '右手') }])
        } else assert.equal(set, null, 'A failed tool without side effects must not retain an empty record')
        assert.equal(notifications.length, committed ? 1 : 0)
        assert.equal(fs.readFileSync(path.join(root, 'vfs/fiction/chapter.md'), 'utf8'), committed ? raw.replace('左手', '右手') : raw)
        assert.equal(fs.existsSync(path.join(root, 'vfs/fiction/unstarted.md')), false)
        const reopened = runtime.projectPiSession(SessionManager.open(manager.getSessionFile()), scenario, root)
        const history = reopened.messages.find(message => message.role === 'tool' && message.toolCallId === 'started')
        const current = live.find(message => message.role === 'tool' && message.toolCallId === 'started')
        for (const key of ['output', 'error', 'displayDetails', 'status']) assert.equal(current[key], history[key], `${scenario}: live/history ${key}`)
        if (scenario === 'queued-failure') assert.match(history.error, /old_text|未找到/)
        if (scenario === 'notify-failure') assert.equal(history.status, 'success')
      } finally { release.resolve(); await held; await run }
    }
    console.log('Verified real queued commits, failure/notification/result stop boundaries, original text, single capture/usage and identical live/reopened receipts.')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}
const watchdog = setTimeout(() => { console.error('Tool lifecycle did not settle'); process.exit(1) }, 30000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(watchdog))
