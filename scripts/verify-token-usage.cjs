const assert = require('node:assert/strict')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')
require('./register-typescript.cjs')
const { addTokenUsage, stageUsage, displayTokenTotals } = require('../src/shared/token-usage.ts')
async function main() {
  const runtime = await loadPiFixture("export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime'; export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';", 'usage')
  runtime.initializeRuntimeConfiguration(path.resolve('resources/ai'))
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  const usage = { input: 10, output: 6, cacheRead: 20, cacheWrite: 30, cacheWrite1h: 12, reasoning: 4, totalTokens: 66,
    cost: { input: 0.1, output: 0.2, cacheRead: 0.3, cacheWrite: 0.4, total: 1 } }
  const toolUsage = { ...usage, cost: { ...usage.cost } }
  let calls = 0, live, toolEnd
  const model = await projectModelFixture(fixture.descriptor, () => fixture.stream(fixture.assistant('', {
    usage, ...(++calls === 1 ? { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'tool', name: 'native', arguments: {} }] } : { content: [{ type: 'text', text: 'Done' }] }),
  })))
  const result = await runtime.runPiSession(model, '', { role: 'user', content: 'run', timestamp: Date.now() }, [{
    name: 'native', label: 'native', description: 'Native tool result with accounting', parameters: { type: 'object', properties: {} },
    execute: async () => {
      assert.deepEqual(live.usage, usage, 'Model usage must arrive before tool execution')
      return { content: [{ type: 'text', text: 'evidence' }], details: { summary: 'display metadata' }, usage: toolUsage }
    },
  }], event => { if (event.type === 'tool_execution_end') toolEnd = event }, undefined, {
    usageStage: 'parent', onUsage: increment => { live = addTokenUsage(live, increment) },
  })
  assert.equal(calls, 2)
  assert.deepEqual(toolEnd.result.usage, toolUsage)
  assert.deepEqual(toolEnd.result.details, { summary: 'display metadata' })
  assert.deepEqual(result.usage, live)
  assert.equal(live.usage.totalTokens, 198)
  assert.equal(live.usage.cacheRead, 60)
  assert.equal(live.usage.cacheWrite1h, 36)
  assert.equal(live.usage.reasoning, 12)
  assert.equal(live.usage.cost.total, 3)
  assert.equal(live.stages.find(item => item.stage === 'parent').usage.totalTokens, 132)
  assert.equal(live.stages.find(item => item.stage === 'conversation:tools').usage.totalTokens, 66)
  assert.deepEqual(displayTokenTotals(usage), { prompt_tokens: 60, completion_tokens: 6, total_tokens: 66 })
  const report = stageUsage(usage, 'child')
  report.usage.cost.total = 100
  assert.equal(usage.cost.total, 1, 'Accounting must not mutate native model records')
  // Subagent hosts report a model response immediately, even if the child later fails.
  let combined, turns = 0
  const reportChild = increment => { combined = addTokenUsage(combined, increment) }
  const failingParent = await projectModelFixture(fixture.descriptor, () => fixture.stream(fixture.assistant('', {
    usage, ...(++turns === 1 ? { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'child', name: 'delegate', arguments: {} }] } : { content: [{ type: 'text', text: 'Failed safely' }] }),
  })))
  await runtime.runPiSession(failingParent, '', { role: 'user', content: 'delegate', timestamp: Date.now() }, [{
    name: 'delegate', label: 'delegate', description: 'Failure after child response', parameters: { type: 'object', properties: {} },
    execute: async () => {
      const child = await projectModelFixture(fixture.descriptor, () => fixture.stream(fixture.assistant('child', { usage })))
      await runtime.runPiSession(child, '', { role: 'user', content: 'child', timestamp: Date.now() }, [], undefined, undefined, { usageStage: 'child', onUsage: reportChild })
      throw new Error('child failed after response')
    },
  }], undefined, undefined, { onUsage: reportChild })
  assert.equal(combined.usage.totalTokens, 198)
  assert.equal(combined.usage.cost.total, 3)
  assert.equal(combined.stages.find(item => item.stage === 'child').usage.totalTokens, 66)
  console.log('Verified native cache/cost/reasoning usage, tool accounting, stage reports, live arrival, failed child accounting and no double counting.')
}
async function verifyUsageLedger() {
  const fs = require('node:fs')
  const os = require('node:os')
  const esbuild = require('esbuild')
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-usage-'))
  const bundle = path.join(sandbox, 'usage-store.cjs')
  process.env.QINGS_USAGE_TEST_DIR = path.join(sandbox, 'user-data')
  try {
    await esbuild.build({
      entryPoints: [path.resolve(__dirname, '../src/main/project/token-usage-store.ts')],
      bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
      plugins: [{ name: 'electron-mock', setup(build) {
        build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'mock' }))
        build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: 'export const app = { getPath: () => process.env.QINGS_USAGE_TEST_DIR };' }))
      } }],
    })
    const store = require(bundle)
    const usage = (input, output) => ({ usage: { input, output, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, reasoning: 1, totalTokens: input + output, cost: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, total: 10 } }, stages: [] })
    const project = path.join(sandbox, 'project')
    const otherProject = path.join(sandbox, 'other-project')
    fs.mkdirSync(project)
    fs.mkdirSync(otherProject)
    const ledger = path.join(project, '.Qings', 'pi-token-usage.jsonl')
    fs.mkdirSync(path.dirname(ledger), { recursive: true })
    fs.writeFileSync(ledger, `${JSON.stringify({ id: 'chat:old', occurredAt: Date.now() - 604800000, endpoint: '', model: '', source: 'historical', usage: usage(7, 2) })}\n`)
    store.recordTokenUsage(project, { id: 'chat:new', occurredAt: Date.now(), provider: 'deepseek', model: 'model-a', source: 'chat', usage: usage(10, 3) })
    store.recordTokenUsage(project, { id: 'chat:new', occurredAt: Date.now(), provider: 'deepseek', model: 'model-a', source: 'chat', usage: usage(10, 3) })
    store.recordTokenUsage(project, { id: 'title:new', occurredAt: Date.now(), provider: 'custom-gateway', model: 'model-a', source: 'title', usage: usage(3, 1) })
    const records = store.getTokenUsageRecords(project)
    delete require.cache[require.resolve(bundle)]
    const reopened = require(bundle).getTokenUsageRecords(project)
    assert.deepEqual(reopened, records, 'Native usage changed on ledger reopen')
    assert.equal(reopened[0].usage.usage.cost.total, 10)
    assert.equal(reopened[0].usage.usage.reasoning, 1)
    assert.equal(reopened[0].usage.usage.cacheWrite1h, 0)
    assert.deepEqual(store.getTokenUsageRecords(otherProject), [], 'Projects must not share usage records')
    assert.equal(records.length, 2, 'Existing request must not be counted twice')
    assert.equal(records.find(record => record.id === 'chat:new').model, 'model-a')
    assert.equal(reopened.find(record => record.id === 'chat:new').provider, 'deepseek')
    assert.equal(reopened.find(record => record.id === 'title:new').provider, 'custom-gateway')
    assert.equal(records.some(record => record.id === 'chat:old'), false, 'Previously imported session usage must be excluded')
    assert.equal(records.reduce((sum, record) => sum + record.usage.usage.totalTokens, 0), 17)
    assert.equal(fs.readFileSync(ledger, 'utf8').trim().split('\n').length, 3, 'Old entries may remain on disk without affecting totals')
    const candidate = { id: 'boundary', occurredAt: Date.now(), provider: 'deepseek', model: 'model-a', source: 'chat', usage: usage(2, 1) }
    for (const mutate of [
      record => { record.id = '' },
      record => { record.occurredAt = Infinity },
      record => { record.source = 'historical' },
      record => { delete record.provider },
      record => { record.provider = 'https://user:secret@api.example.test' },
      record => { record.usage.usage.input = -1 },
      record => { record.usage.usage.output = '1' },
      record => { record.usage.usage.cost.total = NaN },
      record => { delete record.usage.usage.cacheRead },
      record => { record.usage.stages = [{ stage: 'title', usage: null }] },
    ]) {
      const invalid = structuredClone(candidate)
      mutate(invalid)
      store.recordTokenUsage(otherProject, invalid)
      assert.deepEqual(store.getTokenUsageRecords(otherProject), [], 'Invalid model usage must not be recorded')
    }
    const otherLedger = path.join(otherProject, '.Qings', 'pi-token-usage.jsonl')
    fs.mkdirSync(path.dirname(otherLedger), { recursive: true })
    fs.writeFileSync(otherLedger, `broken line\n${JSON.stringify({ ...candidate, provider: undefined, endpoint: '', usage: { ...candidate.usage, stages: [{ stage: 'chat', usage: candidate.usage.usage }] } })}\n{"id":`)
    store.releaseTokenUsageCache(otherProject)
    assert.equal(store.getTokenUsageRecords(otherProject).length, 1, 'Corrupt lines must not hide a valid staged usage record')
    assert.equal(store.getTokenUsageRecords(otherProject)[0].provider, '')
    store.recordTokenUsage(otherProject, { ...candidate, id: 'after-incomplete' })
    store.releaseTokenUsageCache(otherProject)
    assert.equal(store.getTokenUsageRecords(otherProject).length, 2, 'Appending after an incomplete line must preserve both records')
    console.log('Verified token usage ledger, deduplication, title usage, and exclusion of previously imported sessions.')
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}

main().then(verifyUsageLedger).catch(error => { console.error(error); process.exitCode = 1 })
