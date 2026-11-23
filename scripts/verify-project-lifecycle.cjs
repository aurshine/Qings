const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const Module = require('node:module')
const path = require('node:path')

function loadFixture() {
  const compiled = esbuild.buildSync({
    stdin: { contents: [
      "export { DocumentSession } from './src/renderer/src/hooks/document-session'",
      "export { acquireDocumentSession, attachRecoverableEditor, registerEditorSave } from './src/renderer/src/hooks/useRecoverableSave'",
      "export { activateProject, releaseInactiveProject } from './src/renderer/src/workbench/project-lifecycle'",
      "export { queueProjectUIState } from './src/renderer/src/hooks/project-ui-state'",
    ].join('\n'), resolveDir: process.cwd(), sourcefile: 'project-lifecycle-fixture.ts' },
    bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false,
  }).outputFiles[0].text
  const fixture = new Module(path.join(process.cwd(), 'project-lifecycle-fixture.cjs'), module)
  fixture.filename = path.join(process.cwd(), 'project-lifecycle-fixture.cjs')
  fixture.paths = module.paths
  fixture._compile(compiled, fixture.filename)
  return fixture.exports
}

async function main() {
  const released = []
  const ui = new Map()
  global.window = { electronAPI: {
    getProjectUIState: async root => ui.get(root) ?? {},
    patchProjectUIState: async (root, patch) => { const next = { ...(ui.get(root) ?? {}), ...patch }; ui.set(root, next); return next },
    patchProjectEditorViewState: async (root, resourceId, value) => {
      const next = { ...(ui.get(root) ?? {}), editorViewStates: { ...(ui.get(root)?.editorViewStates ?? {}), ...(value ? { [resourceId]: value } : {}) } }
      ui.set(root, next); return next
    },
    releaseProject: async root => { released.push(root) },
    reportError: async () => {},
  } }
  const { DocumentSession, acquireDocumentSession, attachRecoverableEditor, registerEditorSave, activateProject, releaseInactiveProject, queueProjectUIState } = loadFixture()

  const baseline = { value: 'disk', version: 'v1' }
  const writes = []
  const recovered = new DocumentSession('recovery', 'sketch', baseline, async value => {
    writes.push(value)
    return { value, version: 'v2' }
  }, undefined, { read: async () => JSON.stringify({ value: 'draft', baseline }), write: async () => {} })
  // StrictMode runs setup, cleanup and setup again before the IPC read settles.
  attachRecoverableEditor(recovered, () => {})()
  const leave = attachRecoverableEditor(recovered, () => {})
  await recovered.whenReady()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(writes, [], 'Opening a recovered draft attempted a formal write')
  assert.equal(recovered.value, 'draft')
  await leave()
  assert.deepEqual(writes, ['draft'], 'Leaving the editor must flush the recovered draft')

  let releaseDraft
  const draftGate = new Promise(resolve => { releaseDraft = resolve })
  const draftWrites = []
  const session = acquireDocumentSession('project_old', 'file_dirty', () => new DocumentSession(
    'project_old', 'file_dirty', { value: 'disk', version: 'v1' },
    async () => { throw new Error('formal write failed') },
    value => typeof value === 'string',
    { read: async () => null, write: async raw => { draftWrites.push(raw); if (raw) await draftGate } },
    60_000,
  ))
  await session.whenReady()
  const unregister = registerEditorSave(session)
  session.change('unsaved old project text')
  unregister()

  activateProject('project_old')
  activateProject('project_new')
  const release = releaseInactiveProject('project_old')
  await Promise.resolve(); await Promise.resolve()
  assert.deepEqual(released, [], 'Mount was released before its recovery draft became durable')
  releaseDraft()
  await release
  assert.equal(JSON.parse(draftWrites.find(Boolean)).value, 'unsaved old project text')
  assert.deepEqual(released, ['project_old'])

  let previous = 'project_new'
  for (let index = 0; index < 50; index++) {
    const next = `project_${index}`
    activateProject(next)
    await releaseInactiveProject(previous)
    previous = next
  }
  assert.equal(new Set(released).size, 51, 'Repeated switches did not retire every inactive project')
  const beforeCurrent = released.length
  await releaseInactiveProject(previous)
  assert.equal(released.length, beforeCurrent, 'Current project was released')
  const originalPatch = window.electronAPI.patchProjectUIState
  window.electronAPI.patchProjectUIState = async () => { throw new Error('disk unavailable') }
  queueProjectUIState(previous, { appearance: { bgOpacity: 0.6 } })
  activateProject('project_retry')
  await assert.rejects(releaseInactiveProject(previous), /disk unavailable/)
  assert(!released.includes(previous), 'Failed persistence revoked the mount')
  window.electronAPI.patchProjectUIState = originalPatch
  await releaseInactiveProject(previous)
  assert(released.includes(previous), 'Failed release could not be retried')
  let resumeWrite
  const patchGate = new Promise(resolve => { resumeWrite = resolve })
  window.electronAPI.patchProjectUIState = async (...args) => { await patchGate; return originalPatch(...args) }
  queueProjectUIState('project_retry', { appearance: { bgOpacity: 0.7 } })
  activateProject('project_other')
  const pendingRelease = releaseInactiveProject('project_retry')
  activateProject('project_retry')
  resumeWrite()
  await pendingRelease
  assert(!released.includes('project_retry'), 'Reactivated project was released by stale teardown')
  console.log('Verified durable dirty-session release, failed-write retry, reactivation isolation, 50-project bounded retirement, and current-project protection.')
}
function verifyLastProject() {
  const fs = require('node:fs')
  const os = require('node:os')
  require('./register-typescript.cjs')

  const { readLastProjectPath, saveLastProjectPath } = require('../src/main/desktop/last-project-store.ts')
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-last-project-'))
  const userData = path.join(sandbox, 'user-data')
  const first = path.join(sandbox, 'first')
  const second = path.join(sandbox, 'second')

  try {
    assert.equal(readLastProjectPath(userData), null)
    saveLastProjectPath(userData, first)
    assert.equal(readLastProjectPath(userData), first)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(userData, 'last-project.json'), 'utf8')), { path: first })
    saveLastProjectPath(userData, second)
    assert.equal(readLastProjectPath(userData), second)
    assert.equal(fs.existsSync(path.join(first, '.Qings')), false)
    assert.equal(fs.existsSync(path.join(second, '.Qings')), false)
    assert.throws(() => saveLastProjectPath(userData, 'relative/project'), /绝对路径/)
    fs.writeFileSync(path.join(userData, 'last-project.json'), '{invalid')
    assert.equal(readLastProjectPath(userData), null)
    fs.writeFileSync(path.join(userData, 'last-project.json'), JSON.stringify({ path: 'relative/project' }))
    assert.equal(readLastProjectPath(userData), null)
    console.log('Verified the global last-project record contains only an absolute project path.')
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}

main().then(verifyLastProject).catch(error => { console.error(error); process.exitCode = 1 })
