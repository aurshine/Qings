const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const fixture = await modelFixture()
  const plans = [], calls = [], changes = [], cacheKeys = []
  globalThis.novelObserver = await projectModelFixture(fixture.descriptor, (context, options) => {
    cacheKeys.push(options.sessionId)
    assert.equal(options.cacheRetention, 'short')
    calls.push(context)
    const plan = plans.shift()
    assert.ok(plan, 'Unexpected memory request')
    return fixture.stream(fixture.assistant('<observations>反馈</observations>\n<memory-plan>' + JSON.stringify(plan) + '</memory-plan>'))
  })
  const runtime = await loadPiFixture(`
    export { learnMemory } from './src/main/llm/memory/learn'
    export { readMemoryForPrompt } from './src/main/project/memory-service'
    export { openMemoryLearning } from './src/main/project/memory-learning'
    export { initPromptLoader } from './src/main/llm/prompt-loader'
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'
  `, 'novel-observer', {
    './model-resolver': 'export const resolveClientConfig = async () => globalThis.novelObserver',
  })
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-novel-'))
  try {
    runtime.initPromptLoader(path.resolve(__dirname, '..'))
    runtime.initializeRuntimeConfiguration(path.resolve(__dirname, '../resources/ai'))
    const signal = new AbortController().signal
    const topic = '/memory/角色声线.md'
    const edit = { path: '', before: '', dimension: '角色声线', scope: '澪对学姐·求助前',
      kind: '偏好', after: '用敬称保留距离。', evidence: '保留学姐这个称呼' }
    let notes = [], turn = 0
    const run = (text, ...responses) => {
      plans.push(...responses)
      return runtime.learnMemory({ root, signal, notes, sessionId: 'novel', fallback: { provider: 'fixture', model: 'fixture' },
        onUsage() {}, onResourceChange: change => changes.push(change),
        messages: [
          { id: 'past', role: 'user', text: '先设计社团场景', current: false },
          { id: 'draft', role: 'assistant', text: '一律叫名字', current: false },
          { id: 'new', turn: String(++turn), role: 'user', text, current: true },
        ] })
    }
    await runtime.readMemoryForPrompt(root)
    const write = item => ({ read: [], edits: [item] })
    const read = { read: [topic], edits: [] }
    await run(edit.evidence, write(edit))
    assert.equal(changes.length, 1)
    assert.deepEqual(changes[0].resourceIds.sort(), ['/memory/memory.md', topic].sort())
    assert.ok((await runtime.readMemoryForPrompt(root)).value.includes(topic))
    const body = async () => (await runtime.openMemoryLearning(root, signal)).read(topic)
    const original = (await body()).trim()
    assert.match(original, /偏好 · 角色声线 · 澪对学姐·求助前/)
    assert.ok((await runtime.readMemoryForPrompt(root)).value.includes(original))
    assert.equal((await runtime.openMemoryLearning(root, signal)).brief, '- ' + topic + '\n')
    const revision = { ...edit, before: original, path: topic, after: '两人独处时可以改口。', evidence: '独处时可以叫名字' }
    await run(revision.evidence, read, write(revision))
    assert.ok(JSON.stringify(calls.at(-1).messages).includes(original))
    assert.equal(await body(), original.replace(edit.after, revision.after) + '\n')
    const preview = (await runtime.readMemoryForPrompt(root)).value
    assert.ok(preview.includes(revision.after) && !preview.includes(original))
    await run('这一句先试试', { read: [], edits: [] })
    for (const invalid of [
      { ...edit, evidence: '一律叫名字' },
      { ...edit, evidence: '先设计社团场景' },
      { ...edit, dimension: '个人画像' },
      { ...edit, scope: '' },
      { ...edit, kind: '观察' },
      { ...edit, kind: '观察', priorEvidence: '先设计社团场景', path: topic, before: original },
    ]) await assert.rejects(run(edit.evidence, write(invalid)), /作者依据/)
    await assert.rejects(run(edit.evidence, write({ ...edit, path: '/memory/memory.md', before: '- ' + topic })), /同一维度/)
    await assert.rejects(run(edit.evidence, read, read), /超过范围/)
    await assert.rejects(run(edit.evidence, { read: ['/fiction/a.md'], edits: [] }), /只能读取/)
    assert.equal(plans.length, 0)
    assert.match(cacheKeys[0], /^[a-f0-9]{64}$/)
    assert.equal(new Set(cacheKeys).size, 1)
    assert.equal(changes.length, 2)
    const empty = { read: [], edits: [] }
    const trial = { dimension: '关系推进', scope: '澪主动示好', evidence: '她递伞可能更好', hypothesis: '试用小动作代替直说。' }
    const hold = { ...empty, hold: [trial] }
    await assert.rejects(run('试试', hold), /作者依据/)
    notes = await run(trial.evidence, hold)
    assert.equal(notes.length, 1)
    assert.ok(!(await runtime.readMemoryForPrompt(root)).value.includes(trial.hypothesis))
    const noteId = notes[0].id
    const observation = { ...trial, kind: '观察', path: '', before: '', after: '以主动的小动作表达好感。', noteId }
    await assert.rejects(run(trial.evidence, write(observation)), /作者依据/)
    assert.ok(JSON.stringify(calls.at(-1).messages).includes(trial.hypothesis))
    assert.deepEqual(await run('这次不采用', { ...empty, drop: [{ noteId, evidence: '不采用' }] }), [])
    assert.equal((await run(trial.evidence, hold))[0].remaining, 5)
    await assert.rejects(run('继续', { ...empty, drop: [{ noteId, evidence: '一律叫名字' }] }), /作者依据/)
    const originalNotes = notes
    notes = Array.from({ length: 12 }, (_, i) => ({ ...originalNotes[0], id: String(i), scope: '旧情境' + i }))
    notes = await run(trial.evidence, hold)
    assert.equal(notes.length, 12)
    assert.equal(notes[0].id, '1')
    notes = originalNotes
    for (let i = 0; i < 6; i++) notes = await run('继续', empty)
    assert.deepEqual(notes, [])
    notes = [{ ...originalNotes[0], expires: 1 }]
    assert.deepEqual(await run('继续', empty), [])
    assert.ok(!JSON.stringify(calls.at(-1).messages).includes(trial.hypothesis))
    notes = originalNotes
    const evidence = '在车站也让她悄悄把手套递过去'
    notes = await run(evidence, write({ ...observation, evidence }))
    assert.deepEqual(notes, [])
    assert.ok((await (await runtime.openMemoryLearning(root, signal)).read('/memory/关系推进.md')).includes(observation.after))
    assert.ok(!(await runtime.readMemoryForPrompt(root)).value.includes(observation.after))
    console.log('Verified scoped voice learning, topic lookup, correction, evidence isolation and read limits through Mastra and VFS.')
  } finally {
    delete globalThis.novelObserver
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
