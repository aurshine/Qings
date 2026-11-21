const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { loadPiFixture, modelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const runtime = await loadPiFixture(`
    export { createSubagentTool } from './src/main/llm/tools/subagent';
    export { discoverAgents } from './src/main/llm/subagents/upstream/agents';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
  `, 'subagent-output', {
    '../subagent-runtime': `
      import { EventEmitter, once } from 'node:events';
      import { PassThrough } from 'node:stream';
      import path from 'node:path';
      export const bundledAgentsDirectory = () => globalThis.__qingSubagentOutputDirectory;
      export const withSubagentRuntime = (_options, run) => run();
      export function spawnPi() {
        const fixture = globalThis.__qingSubagentOutputFixture;
        const proc = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
        queueMicrotask(async () => {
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
          const records = fixture.messages.map(message => JSON.stringify({ type: 'message_end', message })).join('\\n');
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
  const text = value => ({ type: 'text', text: value })
  const long = '\uFEFF' + '界'.repeat(96 * 1024) + '¢€😀\r\n尾部'
  const stage = '最近阶段报告：伤口在左手。\r\n\n第二个文本块。'
  const messages = [
    fixture.assistant('更早的报告不得拼接'),
    fixture.assistant('', { content: [text('最近阶段报告：伤口在左手。\r\n'), { type: 'thinking', thinking: '私有思考不得输出' }, text('第二个文本块。')] }),
  ]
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
      await assert.rejects(run({ messages: [...messages, fixture.assistant('', { content: [], stopReason: 'error', errorMessage: 'model failed' })], exitCode: 1 }),
        error => error.message === 'model failed\n\n阶段报告：\n' + stage)
    }],
    ['final failure text takes precedence', async () => {
      await assert.rejects(run({ messages: [...messages, fixture.assistant('失败时的最后报告', { stopReason: 'error', errorMessage: 'model failed' })], exitCode: 1 }),
        error => error.message === 'model failed\n\n阶段报告：\n失败时的最后报告')
    }],
    ['failure without stage', async () => {
      await assert.rejects(run({ messages: [fixture.assistant('', { content: [], stopReason: 'error', errorMessage: 'model failed' })], exitCode: 1 }),
        error => error.message === 'model failed')
    }],
    ['empty aborted response preserves latest stage', async () => {
      await assert.rejects(run({ messages: [...messages, fixture.assistant('', { content: [], stopReason: 'aborted' })] }),
        error => error.message === 'Subagent was aborted\n\n阶段报告：\n' + stage)
    }],
    ['runtime warnings cannot replace cancellation', async () => {
      await assert.rejects(run({ messages: [...messages, fixture.assistant('', { content: [], stopReason: 'aborted' })],
        stderr: '(node:123) [DEP0180] DeprecationWarning: fs.Stats constructor is deprecated.\n' }),
        error => error.message === 'Subagent was aborted\n\n阶段报告：\n' + stage)
    }],
    ['empty success stays empty', async () => {
      const result = await run({ messages: [...messages, fixture.assistant('', { content: [] })] })
      assert.equal(result.details.receipt.ok, true)
      assert.equal(result.details.receipt.data.report, '')
    }],
    ['fragmented stderr', async () => {
      await assert.rejects(run({ messages: [], stderr: '诊断：模型请求失败¢€😀', exitCode: 1, chunkSizes: [1] }),
        error => error.message === '诊断：模型请求失败¢€😀')
    }],
  ]
  let failures = 0
  try {
    for (const [name, verify] of checks) {
      try { await verify() }
      catch (error) { failures++; console.error(`${name}: ${error.message.slice(0, 400)}`) }
    }
    assert.equal(failures, 0, 'Subagent output regression checks failed')
    console.log('Verified fragmented UTF-8 stdout/stderr, full multi-block reports, latest failure-stage fallback and empty-success isolation.')
  } finally {
    delete globalThis.__qingSubagentOutputFixture
    delete globalThis.__qingSubagentOutputDirectory
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const watchdog = setTimeout(() => { console.error('Subagent output verification timed out'); process.exit(1) }, 30000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(watchdog))
