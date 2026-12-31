const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const esbuild = require('esbuild')
require('./register-typescript.cjs')
const store = require('../src/main/project/project-ui-state-store.ts')
const { mountProjectResources } = require('../src/main/project/project-lifecycle.ts')
const skillStore = require('../src/main/project/skill-service.ts')

async function main() {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-ui-state-'))
  const first = path.join(sandbox, 'A'), second = path.join(sandbox, 'B')
  fs.mkdirSync(first); fs.mkdirSync(second)
  const stateFile = path.join(first, 'ui-state.json')
  const configFile = path.join(first, 'config.json')
  const originalRename = fs.renameSync
  let diskWrites = 0
  fs.renameSync = (...args) => { diskWrites++; return originalRename(...args) }
  try {
    assert.deepEqual(store.readProjectUIState(first), {})
    assert.equal(store.getProjectName(first), 'A')
    assert.deepEqual(fs.readdirSync(first), [])
    store.patchProjectUIState(first, { appearance: { bgOpacity: 0.6, bgMode: 'tile' } })
    assert.equal(fs.existsSync(configFile), false)
    const oldConfig = JSON.stringify({ projectName: '旧作品' })
    fs.writeFileSync(configFile, oldConfig)
    await mountProjectResources(first)
    assert.equal(store.getProjectName(first), 'A')
    assert.deepEqual(store.readProjectUIState(first), { appearance: { bgOpacity: 0.6, bgMode: 'tile' } })
    await Promise.all([
      Promise.resolve().then(() => store.setProjectName(first, ' 新作品 ')),
      Promise.resolve().then(() => store.patchProjectUIState(first, { appearance: { themeId: 'ia-dark' } })),
      Promise.resolve().then(() => store.patchProjectUIState(first, { writingPreferences: { fontSize: 26 } })),
    ])
    assert.equal(store.getProjectName(first), '新作品')
    assert.equal(store.getProjectName(second), 'B')
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).projectName, '新作品')
    assert.equal(fs.readFileSync(configFile, 'utf8'), oldConfig)
    assert.deepEqual(store.readProjectUIState(first).appearance, { bgOpacity: 0.6, bgMode: 'tile', themeId: 'ia-dark' })
    const beforeNoOp = diskWrites
    store.patchProjectUIState(first, { appearance: { bgOpacity: 0.6 } })
    store.setProjectName(first, '新作品')
    assert.equal(diskWrites, beforeNoOp, 'Unchanged patch wrote to disk')
    const background = { glassTransparency: 88, glassBlur: 0, bgX: 0, bgY: 100, bgZoom: 1.75, followBackground: false }
    store.patchProjectUIState(first, { appearance: background })
    assert.deepEqual(store.readProjectUIState(first).appearance, { ...background, bgOpacity: 0.6, bgMode: 'tile', themeId: 'ia-dark' })
    assert.equal(store.readProjectUIState(second).appearance, undefined)
    store.patchProjectUIState(second, { writingPreferences: { letterSpacing: 1.5, documentWidth: 800 } })
    assert.deepEqual(store.readProjectUIState(second).writingPreferences, { letterSpacing: 1.5, documentWidth: 800 }, 'Typography must survive disk reload')
    for (const { id } of require('../src/shared/writing-fonts.ts').WRITING_FONTS) {
      store.patchProjectUIState(second, { writingPreferences: { font: id } })
      assert.equal(store.readProjectUIState(second).writingPreferences.font, id, 'Selected font must survive disk reload')
      assert.equal(store.readProjectUIState(second).writingPreferences.documentWidth, 800, 'Font selection must preserve other typography')
    }
    const chapter = '/fiction/梦蝶篇/正文.md'
    for (const patch of [
      { appearance: { bgOpacity: NaN } }, { appearance: { bgOpacity: 1.1 } },
      { appearance: { glassTransparency: 101 } }, { appearance: { glassBlur: -1 } },
      { appearance: { bgX: -1 } }, { appearance: { bgY: Infinity } }, { appearance: { bgZoom: 0.9 } },
      { appearance: { followBackground: 'true' } }, { appearance: { bgZoom: 3.01 } },
      { appearance: { bgMode: 'stretch' } }, { appearance: { themeId: 'unknown' } },
      { appearance: { fontFamily: 'unused' } }, { writingPreferences: { fontSize: 31 } },
      { writingPreferences: { lineHeight: 0 } }, { writingPreferences: { font: 'fake' } },
      { writingPreferences: { letterSpacing: -0.1 } }, { writingPreferences: { letterSpacing: 3.1 } },
      { writingPreferences: { letterSpacing: Infinity } }, { writingPreferences: { documentWidth: 639 } },
      { writingPreferences: { documentWidth: 1201 } }, { writingPreferences: { documentWidth: 800.5 } },
      { writingPreferences: { showLineNumbers: 1 } }, { writingPreferences: { canvasAlignment: 'right' } },
      { editorViewStates: Object.fromEntries(Array.from({ length: 101 }, (_, i) => ['/fiction/' + i + '.md', { state: {}, updatedAt: 0 }])) },
      { editorViewStates: { '../escape.md': { state: {}, updatedAt: 0 } } },
      { editorViewStates: { [chapter]: { state: {}, updatedAt: Infinity } } },
      { lastActiveFile: '../escape.md' }, { unknown: true }, { projectName: '绕过重命名' },
    ]) assert.throws(() => store.patchProjectUIState(first, patch), /无效/)
    for (const address of ['file_old', '/fiction', '/fiction/../secret.md', '/fiction/.git/file.md', '/fiction//file.md', 'D:\\file.md', '/outside/file.md']) {
      assert.throws(() => store.patchProjectEditorViewState(first, address, { state: {}, updatedAt: 0 }), /地址或状态值无效/)
    }
    const saved = fs.readFileSync(stateFile)
    for (const damaged of [Buffer.from('{broken'), Buffer.from('{"appearance":{"bgMode":"invalid"}}'), Buffer.from([0xff])]) {
      fs.writeFileSync(stateFile, damaged)
      assert.throws(() => store.patchProjectUIState(first, { appearance: { bgOpacity: 0.8 } }))
      assert.throws(() => store.setProjectName(first, '不能覆盖'))
      assert.deepEqual(fs.readFileSync(stateFile), damaged, 'Corrupt configuration was overwritten')
    }
    fs.writeFileSync(stateFile, saved)
    fs.renameSync = () => { throw new Error('injected UI write failure') }
    assert.throws(() => store.patchProjectUIState(first, { appearance: { bgOpacity: 0.8 } }), /injected/)
    assert.throws(() => store.setProjectName(first, '写入失败'), /injected/)
    assert.deepEqual(fs.readFileSync(stateFile), saved)
    fs.renameSync = originalRename
    for (const name of ['', '两\n行', '字'.repeat(1000)]) {
      assert.throws(() => store.setProjectName(first, name), /项目名/)
    }
    store.setProjectName(second, '另一个作品')
    assert.equal(store.getProjectName(second), '另一个作品')
    assert.equal(fs.existsSync(path.join(second, 'config.json')), false)

    // Exercise the production renderer coordinator with real file storage and controlled IPC delays.
    const compiled = esbuild.buildSync({ entryPoints: ['src/renderer/src/hooks/project-ui-state.ts'], bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false }).outputFiles[0].text
    const rendererModule = new Module(path.join(process.cwd(), 'ui-state-verification.cjs'), module)
    rendererModule.filename = path.join(process.cwd(), 'ui-state-verification.cjs')
    rendererModule.paths = module.paths
    rendererModule._compile(compiled, rendererModule.filename)
    const ui = rendererModule.exports
    let reads = 0, writes = 0, viewWrites = 0, releaseRead, releaseWrite, writeGate, fail = false
    const readGate = new Promise(resolve => { releaseRead = resolve })
    global.window = { electronAPI: {
      reportError: async () => {},
      getProjectUIState: async root => { reads++; await readGate; return store.readProjectUIState(root) },
      patchProjectUIState: async (root, patch) => { writes++; if (writeGate) await writeGate; if (fail) throw new Error('injected IPC failure'); return store.patchProjectUIState(root, patch) },
      patchProjectEditorViewState: async (root, resourceId, viewState) => { viewWrites++; if (fail) throw new Error('injected IPC failure'); return store.patchProjectEditorViewState(root, resourceId, viewState) },
    } }
    const loads = Array.from({ length: 15 }, () => ui.loadProjectUIState(first))
    assert.equal(reads, 1, 'Concurrent consumers duplicated loading')
    ui.queueProjectUIState(first, { appearance: { bgMode: 'contain' } })
    releaseRead(); await Promise.all(loads)
    assert.equal(ui.projectUIStateSnapshot(first).appearance.bgMode, 'contain', 'Loading erased an optimistic patch')
    for (let i = 0; i < 100; i++) ui.queueProjectUIState(first, { appearance: { bgOpacity: 0.3 + (i % 7) / 10 }, writingPreferences: { fontSize: 14 + (i % 17) } })
    await ui.flushProjectUIStates()
    assert.equal(writes, 1, '100 changes were not coalesced')
    assert.equal(store.readProjectUIState(first).appearance.bgOpacity, 0.4)
    let notified = 0
    const detach = ui.subscribeProjectUIState(first, () => notified++)
    writeGate = new Promise(resolve => { releaseWrite = resolve })
    ui.queueProjectUIState(first, { appearance: { bgMode: 'tile' } })
    const saving = ui.flushProjectUIState(first)
    await Promise.resolve(); await Promise.resolve()
    ui.queueProjectUIState(first, { appearance: { bgMode: 'cover', bgOpacity: 0.9 } })
    await ui.loadProjectUIState(second)
    ui.queueProjectUIState(second, { appearance: { bgMode: 'contain' } })
    releaseWrite(); writeGate = undefined
    await saving; await ui.flushProjectUIStates()
    assert.equal(store.readProjectUIState(first).appearance.bgMode, 'cover')
    assert.equal(ui.projectUIStateSnapshot(first).appearance.bgOpacity, 0.9)
    assert.equal(store.readProjectUIState(second).appearance.bgMode, 'contain')
    assert(notified > 0); detach()
    const afterDetach = notified
    fail = true
    ui.queueProjectUIState(first, { writingPreferences: { fontSize: 30 } })
    await assert.rejects(ui.flushProjectUIStates(), /injected/)
    assert.equal(store.readProjectUIState(first).writingPreferences.fontSize, 28)
    ui.queueProjectUIState(first, { writingPreferences: { lineHeight: 2.4 } })
    fail = false
    await ui.flushProjectUIStates()
    assert.deepEqual(store.readProjectUIState(first).writingPreferences, { fontSize: 30, lineHeight: 2.4 })
    assert.equal(notified, afterDetach, 'Disposed listener still ran')
    const beforeTimer = writes
    ui.queueProjectUIState(second, { appearance: { bgOpacity: 1 } })
    await new Promise(resolve => setTimeout(resolve, 400))
    assert.equal(writes, beforeTimer + 1, 'Bounded timer did not persist the last preference')
    assert.equal(store.readProjectUIState(second).appearance.bgOpacity, 1)
    ui.queueProjectEditorViewState(first, chapter, { state: { scrollTop: 80 }, updatedAt: 10 })
    ui.queueProjectEditorViewState(first, chapter, { state: { scrollTop: 120 }, updatedAt: 20 })
    await ui.flushProjectUIState(first)
    assert.equal(viewWrites, 1, 'One document view was not coalesced to one incremental write')
    assert.equal(store.readProjectUIState(first).editorViewStates[chapter].state.scrollTop, 120)
    assert.equal(store.getProjectName(first), '新作品', 'Preference and view saves must preserve the project name')
    const { skills } = await skillStore.listVfsSkills(first)
    assert(skills.length > 0)
    const seen = new Set()
    for (const summary of skills) for (const reference of summary.references) {
      assert(!seen.has(reference.path), 'Skill resource addresses collided')
      seen.add(reference.path)
      if (reference.kind !== 'file') continue
      const document = await skillStore.readVfsSkill(first, reference.path)
      assert.equal(document.path, reference.path)
      assert.equal((await skillStore.readVfsSkill(second, reference.path)).path, document.path)
      const position = { state: { format: 'body-lines-v1', headLine: 1, headColumn: 0, scrollTop: 80 }, updatedAt: 30 }
      ui.queueProjectEditorViewState(first, document.path, position)
      await ui.flushProjectUIStates()
      assert.deepEqual(store.readProjectUIState(first).editorViewStates[document.path], position)
    }
    const original = await skillStore.readVfsSkill(first, skills[0].path)
    ui.queueProjectEditorViewState(second, original.path, { state: { scrollTop: 160 }, updatedAt: 31 })
    await ui.flushProjectUIStates()
    assert.equal(store.readProjectUIState(first).editorViewStates[original.path].state.scrollTop, 80)
    assert.equal(store.readProjectUIState(second).editorViewStates[original.path].state.scrollTop, 160)
    for (let index = 0; index < 105; index++) store.patchProjectEditorViewState(first, '/fiction/' + index + '.md', { state: {}, updatedAt: index + 100 })
    assert.equal(Object.keys(store.readProjectUIState(first).editorViewStates).length, 100)
    assert.equal(store.readProjectUIState(first).editorViewStates[chapter], undefined)
    await ui.releaseProjectUIState(first)
    const beforeReload = reads
    await ui.loadProjectUIState(first)
    assert.equal(reads, beforeReload + 1, 'Released project UI state remained cached')
    console.log('Verified project names stored with UI state, concurrent name/appearance patches, strict validation, no-op writes, corruption/atomic failures, 15 consumers/1 read, 100 changes/1 write, delayed saves, project isolation, project Skill definition/reference identities and close flush, cache release and retained failed patches.')
  } finally {
    fs.renameSync = originalRename
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}
async function verifyPortability() {

  const { loadPiFixture } = require('./pi-verification-fixture.cjs')
  const { readProjectUIState, patchProjectUIState } = require('../src/main/project/project-ui-state-store.ts')
  const { getTokenUsageRecords, recordTokenUsage } = require('../src/main/project/token-usage-store.ts')

  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-portability-'))
  const first = path.join(sandbox, 'first')
  const second = path.join(sandbox, 'second')
  const copy = path.join(sandbox, 'copied')
  const { readAISettings, patchAISettings } = await loadPiFixture(`export { readAISettings, patchAISettings } from './src/main/project/ai-settings-store';`, 'portability')
  try {
    fs.mkdirSync(first)
    fs.mkdirSync(second)
    await patchAISettings(first, { defaultProvider: 'custom', defaultModel: 'writer',
      modelThinkingLevels: { 'custom/writer': 'high', 'custom/editor': 'low' } })
    patchProjectUIState(first, { appearance: { themeId: 'ia-dark' } })
    patchProjectUIState(first, { lastActiveFile: '/fiction/chapters/opening.md' })
    assert.throws(() => patchProjectUIState(first, { untitledSessionId: 'untitled_11111111-1111-4111-8111-111111111111' }), /字段或值无效/)
    assert.throws(() => patchProjectUIState(first, { recentManuscripts: ['chapters/opening.md'] }), /字段或值无效/)
    assert.equal(Object.hasOwn(readProjectUIState(first), 'recentManuscripts'), false)
    const uiStateFile = path.join(first, 'ui-state.json')
    const savedState = JSON.parse(fs.readFileSync(uiStateFile, 'utf8'))
    fs.writeFileSync(uiStateFile, JSON.stringify({ ...savedState, recentManuscripts: ['chapters/opening.md'] }))
    assert.throws(() => readProjectUIState(first), /格式无效/)
    assert.throws(() => patchProjectUIState(first, { lastActiveFile: '/fiction/chapters/opening.md' }), /格式无效/)
    fs.writeFileSync(uiStateFile, JSON.stringify(savedState))
    recordTokenUsage(first, { id: 'chat:one', occurredAt: Date.now(), provider: 'example', model: 'writer', source: 'chat', usage: { usage: { input: 2, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 5, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stages: [] } })

    assert.equal(readAISettings(second).defaultModel, '')
    assert.deepEqual(readProjectUIState(second), {})
    assert.deepEqual(getTokenUsageRecords(second), [])

    fs.cpSync(first, copy, { recursive: true })
    assert.deepEqual(readAISettings(copy), readAISettings(first))
    assert.deepEqual(readProjectUIState(copy), readProjectUIState(first))
    assert.deepEqual(getTokenUsageRecords(copy), getTokenUsageRecords(first))
    assert.equal(fs.existsSync(path.join(sandbox, 'ai-settings.json')), false)
    assert.equal(fs.existsSync(path.join(sandbox, 'pi-token-usage.jsonl')), false)
    console.log('Verified project settings, UI state, and usage are isolated and survive copying to a different path.')
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }

}

main().then(verifyPortability).catch(error => { console.error(error); process.exitCode = 1 })
