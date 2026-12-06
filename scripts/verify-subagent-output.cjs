const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const runtime = await loadPiFixture(`
    export { createSubagentTool } from './src/main/llm/tools/subagent';
    export { discoverAgents } from './src/main/llm/subagents/upstream/agents';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
    export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime';
    export { sessionEventForDisplay } from './src/main/llm/conversation/stream-events';
    export { applyChunk } from './src/shared/chat-projection';
    export { projectPiSession, readRecordedToolText } from './src/main/sessions/pi-session-projection';
    export { projectToolResult, toolSuccess, toolFailure } from './src/main/llm/tools/common/tool-result';
  `, 'subagent-output', {
    '../subagent-runtime': `
      import { EventEmitter, once } from 'node:events';
      import { PassThrough } from 'node:stream';
      import path from 'node:path';
      export const bundledAgentsDirectory = () => globalThis.__qingSubagentOutputDirectory;
      export const withSubagentRuntime = (_options, run) => run();
      export function spawnPi(_args, _cwd, _access, onModelAttempt) {
        const fixture = globalThis.__qingSubagentOutputFixture;
        const proc = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
        queueMicrotask(async () => {
          for (const model of fixture.models ?? []) onModelAttempt?.(model);
          const ended = Promise.all([once(proc.stdout, 'end'), once(proc.stderr, 'end')]);
          const write = (stream, text) => {
            const bytes = Buffer.from(text);
            const sizes = fixture.chunkSizes ?? [1, 2, 3, 5, 16381];
            for (let offset = 0, index = 0; offset < bytes.length; index++) {
              const end = Math.min(bytes.length, offset + sizes[index % sizes.length]);
              stream.write(bytes.subarray(offset, end));
              offset = end;
            }
            stream.end();
          };
          const events = fixture.events ?? fixture.messages.map(message => ({ type: 'message_end', message }));
          const records = events.map(event => JSON.stringify(event)).join('\\n');
          write(proc.stdout, records + (fixture.trailingNewline === false ? '' : '\\n'));
          write(proc.stderr, fixture.stderr ?? '');
          await ended;
          proc.emit('close', fixture.exitCode ?? 0);
        });
        return proc;
      }
    `,
  })
  runtime.initializeRuntimeConfiguration(path.resolve('resources/ai'))
  const fixture = await modelFixture()
  const root = process.cwd()
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-output-role-'))
  globalThis.__qingSubagentOutputDirectory = directory
  fs.writeFileSync(path.join(directory, 'output-probe.md'), '---\nname: output-probe\ndescription: 验证输出\ntools: []\naccess:\n  workspace: none\n  plot: none\n  skills: none\n  memory: none\n---\n交回完整报告。')
  const agent = runtime.discoverAgents()[0].name
  const tool = runtime.createSubagentTool({ root, context: { rootPath: root }, tools: [], onUsage: () => {} })
  const run = output => {
    globalThis.__qingSubagentOutputFixture = output
    return tool.execute('output', { agent, task: 'output regression' }, undefined, undefined, { cwd: root, thinkingLevel: 'off' })
  }
  const expectFailure = async (output, expected) => {
    const result = await run(output)
    assert.equal(result.isError, true)
    assert.deepEqual(result.content, [{ type: 'text', text: expected }])
    assert.equal(result.details.subagent.model, undefined, 'An unattempted model must not be recorded')
  }
  const text = value => ({ type: 'text', text: value })
  const long = '\uFEFF' + '界'.repeat(96 * 1024) + '¢€😀\r\n尾部'
  const stage = '最近阶段报告：伤口在左手。\r\n\n第二个文本块。'
  const messages = [
    fixture.assistant('更早的报告不得拼接'),
    fixture.assistant('', { content: [text('最近阶段报告：伤口在左手。\r\n'), { type: 'thinking', thinking: '私有思考不得输出' }, text('第二个文本块。')] }),
  ]
  async function verifyTimeline() {
    const { SessionManager } = await import('@earendil-works/pi-coding-agent')
    const callId = 'delegate'
    const readBody = '原文'.repeat(4300) + '尾页'
    const report = '**任务报告**\n\n' + '完整结论。'.repeat(100)
    const explanation = '我会核对人物设定。'
    const partError = '该资源不存在'
    const searchError = '检索失败，保留原话。'
    const read = runtime.projectToolResult(runtime.toolSuccess('read', 'child-read', { items: [
      { path: '/fiction/第二章.md', text: readBody },
      { path: '/fiction/缺失.md', code: 'NOT_FOUND', error: partError },
    ] }))
    const search = runtime.projectToolResult(runtime.toolFailure('search', 'child-search', searchError))
    const start = (toolName, toolCallId, args) => ({ type: 'tool_execution_start', toolName, toolCallId, args })
    const end = (toolName, toolCallId, result, isError = false) => ({ type: 'tool_execution_end', toolName, toolCallId, result, isError })
    const note = { type: 'message_end', message: fixture.assistant('', { stopReason: 'toolUse', content: [
      { type: 'thinking', thinking: 'fixture hidden text' }, text(explanation),
    ] }) }
    const firstModel = { provider: 'auxiliary', model: 'first' }
    const nextModel = { provider: 'auxiliary', model: 'second' }
    for (const fails of [false, true]) {
      const models = fails ? [firstModel] : [firstModel, nextModel]
      globalThis.__qingSubagentOutputFixture = { models: [firstModel, ...models], events: [
        note,
        start('read', 'child-read', { requests: [{ path: '/fiction/第二章.md' }, { path: '/fiction/缺失.md' }] }),
        end('read', 'child-read', read),
        start('search', 'child-search', { path: '/backstage', query: '雾角' }),
        end('search', 'child-search', search, true),
        ...(fails ? [start('read', 'interrupted', { requests: [{ path: '/fiction/第二章.md' }] })] : []),
        { type: 'message_end', message: fails ? fixture.assistant('', { content: [], stopReason: 'error', errorMessage: '子任务中断' }) : fixture.assistant(report) },
      ], exitCode: Number(fails) }
      const model = await projectModelFixture(fixture.descriptor, context => {
        const result = context.messages.find(message => message.role === 'toolResult')
        if (result) {
          assert.equal(result.isError, fails)
          assert.equal(result.details.receipt.ok, !fails)
          assert.doesNotMatch(result.content[0].text, /child-read|fixture hidden text|原文原文/)
          if (fails) assert.match(result.content[0].text, /子任务中断[\s\S]*阶段报告：[\s\S]*建议：先核对阶段报告和相关资源状态/)
          return fixture.stream(fixture.assistant('handled'))
        }
        return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
          { type: 'toolCall', id: callId, name: 'subagent', arguments: { agent, task: '核对文本' } },
        ] }))
      })
      const manager = SessionManager.create(root, path.join(directory, String(fails)))
      const live = [], updates = [], modelUpdates = []
      await runtime.runPiSession(model, 'fixture', { role: 'user', content: '检查', timestamp: Date.now() }, [tool], event => {
        const chunk = runtime.sessionEventForDisplay(event)
        if (!chunk) return
        if (chunk.event?.type === 'subagent_step') updates.push(chunk.event.step)
        runtime.applyChunk(live, chunk)
        if (chunk.event?.type === 'subagent_model') {
          const card = live.find(message => message.role === 'tool' && message.toolCallId === callId)
          modelUpdates.push([card?.status, card?.subagentModel])
        }
      }, undefined, { sessionManager: manager, cwd: root, promptSkills: [] })
      const expected = [explanation, 'read:running', 'read:success', 'search:running', 'search:error']
      if (fails) expected.push('read:running')
      assert.deepEqual(updates.map(step => step.role === 'assistant' ? step.content : step.toolName + ':' + step.status), expected)
      const card = live.find(message => message.role === 'tool')
      const reopened = SessionManager.open(manager.getSessionFile())
      const saved = runtime.projectPiSession(reopened, 'recorded', root).messages.find(message => message.role === 'tool')
      assert.deepEqual(modelUpdates, models.map(model => ['running', model]), 'Publish the actual model while running and when it changes')
      assert.deepEqual(card.subagentModel, models.at(-1))
      assert.deepEqual(saved.subagentModel, card.subagentModel)
      assert.deepEqual(saved.subagentSteps, card.subagentSteps)
      assert.deepEqual(saved.error, card.error)
      assert.deepEqual(saved.displayDetails, card.displayDetails)
      const [visibleNote, childRead, childSearch, interrupted] = saved.subagentSteps
      assert.equal(visibleNote.content, explanation)
      assert.equal(childSearch.error, searchError)
      assert.equal(JSON.parse(childRead.displayDetails).items[1].error, partError)
      assert.doesNotMatch(JSON.stringify(saved.subagentSteps), /fixture hidden text|完整结论/)
      if (fails) assert.equal(interrupted.error, '执行中断，未收到工具回执')
      else assert.equal(JSON.parse(saved.displayDetails).report, report)
      assert.deepEqual(runtime.readRecordedToolText(reopened, callId, 0, 8000, 'child-read'), { text: readBody.slice(8000), nextOffset: null })
      assert.equal(runtime.readRecordedToolText(reopened, callId, 1, 0, 'child-read'), null)
      assert.equal(runtime.readRecordedToolText(reopened, callId, 0, 0, 'child-search'), null)
      reopened.branch(reopened.getBranch().find(entry => entry.type === 'message' && entry.message.role === 'user').id)
      assert.equal(runtime.readRecordedToolText(reopened, callId, 0, 0, 'child-read'), null)
    }
  }
  const checks = [
    ['fragmented long report', async () => {
      const result = await run({ messages: [fixture.assistant('', { content: [text(long), { type: 'thinking', thinking: 'private' }, text('FINAL BLOCK')] })] })
      assert.equal(result.details.receipt.data.report === long + '\nFINAL BLOCK', true, 'UTF-8 report changed across byte chunks')
      assert.equal(result.content[0].text.endsWith(long + '\nFINAL BLOCK</qings_report>\n</qings_subagent>'), true)
    }],
    ['last record without newline', async () => {
      const result = await run({ messages: [fixture.assistant('¢€😀尾部')], trailingNewline: false, chunkSizes: [1] })
      assert.equal(result.details.receipt.data.report, '¢€😀尾部')
    }],
    ['empty failed response preserves latest stage', async () => {
      await expectFailure({ messages: [...messages, fixture.assistant('', { content: [], stopReason: 'error', errorMessage: 'model failed' })], exitCode: 1 },
        'model failed\n\n阶段报告：\n' + stage)
    }],
    ['final failure text takes precedence', async () => {
      await expectFailure({ messages: [...messages, fixture.assistant('失败时的最后报告', { stopReason: 'error', errorMessage: 'model failed' })], exitCode: 1 },
        'model failed\n\n阶段报告：\n失败时的最后报告')
    }],
    ['failure without stage', async () => {
      await expectFailure({ messages: [fixture.assistant('', { content: [], stopReason: 'error', errorMessage: 'model failed' })], exitCode: 1 },
        'model failed')
    }],
    ['empty aborted response preserves latest stage', async () => {
      await expectFailure({ messages: [...messages, fixture.assistant('', { content: [], stopReason: 'aborted' })] },
        '[CANCELLED] Subagent was aborted\n\n阶段报告：\n' + stage)
    }],
    ['runtime warnings cannot replace cancellation', async () => {
      await expectFailure({ messages: [...messages, fixture.assistant('', { content: [], stopReason: 'aborted' })],
        stderr: '(node:123) [DEP0180] DeprecationWarning: fs.Stats constructor is deprecated.\n' },
        '[CANCELLED] Subagent was aborted\n\n阶段报告：\n' + stage)
    }],
    ['empty success stays empty', async () => {
      const result = await run({ messages: [...messages, fixture.assistant('', { content: [] })] })
      assert.equal(result.details.receipt.ok, true)
      assert.equal(result.details.receipt.data.report, '')
    }],
    ['fragmented stderr', async () => {
      await expectFailure({ messages: [], stderr: '诊断：模型请求失败¢€😀', exitCode: 1, chunkSizes: [1] },
        '诊断：模型请求失败¢€😀')
    }],
    ['live and reopened timeline', verifyTimeline],
  ]
  let failures = 0
  try {
    for (const [name, verify] of checks) {
      try { await verify() }
      catch (error) { failures++; console.error(`${name}: ${error.message.slice(0, 400)}`) }
    }
    assert.equal(failures, 0, 'Subagent output regression checks failed')
    console.log('Verified fragmented UTF-8, complete reports, failure-stage fallback, live and reopened timelines, and branch-scoped child reads.')
  } finally {
    delete globalThis.__qingSubagentOutputFixture
    delete globalThis.__qingSubagentOutputDirectory
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const watchdog = setTimeout(() => { console.error('Subagent output verification timed out'); process.exit(1) }, 30000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(watchdog))
