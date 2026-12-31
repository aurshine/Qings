const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('./register-typescript.cjs')
const { DocumentSession, DocumentConflict } = require('../src/renderer/src/hooks/document-session.ts')
const { saveDocumentDraft, readDocumentDraft } = require('../src/main/project/editor-draft-store.ts')
const { MAX_MANUSCRIPT_BYTES } = require('../src/shared/manuscript.ts')
const { characterCount } = require('../src/shared/character-count.ts')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-document-sessions-'))
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
async function main() {
  let writes = 0, recoveries = 0, raw = null
  let release
  const draftIO = { read: async () => raw, write: async value => { recoveries++; raw = value } }
  const session = new DocumentSession(root, 'file', { value: '---\ntype: chapter\n---\n基线 😀', version: 'initial' }, async value => { writes++; return { value, version: value } }, undefined, draftIO, 20)
  await session.whenReady()
  async function checkCleanFlush() {
    const previous = { writes, recoveries }
    let notifications = 0
    const unsubscribe = session.subscribe(() => { notifications++ })
    await session.flush()
    await session.persist()
    unsubscribe()
    assert.deepEqual({ writes, recoveries }, previous, 'Leaving a clean document should not write or clear drafts')
    assert.equal(notifications, 0, 'A clean document should not flash saving or cause redraws')
  }
  await checkCleanFlush()
  assert.equal(session.contentCount, characterCount(session.value), 'The session must count its complete body, including YAML-like text')
  session.change('---\ntype: a longer category\n---\n基线 😀')
  assert.equal(session.contentCount, characterCount(session.value), 'Editing YAML-like body text must update the count')
  for (let i = 0; i < 100; i++) {
    session.change('输入 ' + i)
    assert.equal(session.contentCount, characterCount(session.value))
    assert.equal(session.contentCount, characterCount(session.value), 'Repeated consumers share the current count')
  }
  assert.equal(recoveries, 0)
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(writes, 1)
  assert.equal(recoveries, 2, 'One latest recovery snapshot and one cleanup')
  assert.equal(session.editRevision, 101)
  assert.equal(session.status, 'clean')
  await checkCleanFlush()
  session.change('temporary edit')
  await session.persist()
  assert.equal(JSON.parse(raw).value, 'temporary edit')
  session.change(session.baseline.value)
  await session.flush()
  assert.equal(raw, null, 'Undoing to the baseline must still clear an earlier recovery draft')
  assert.equal(writes, 1)
  session.write = async value => { writes++; await new Promise(resolve => { release = resolve }); return { value: value.trim(), version: value } }
  session.change(' first ')
  const saving = session.flush()
  await tick()
  session.change('newest')
  release(); await tick(); release(); await saving
  assert.equal(session.value, 'newest')
  assert.equal(session.contentCount, characterCount('newest'))
  assert.equal(session.baseline.value, 'newest')
  session.write = async () => { throw new DocumentConflict('external') }
  session.change('unsaved')
  await assert.rejects(session.flush(), DocumentConflict)
  assert.equal(session.status, 'conflict')
  assert.equal(JSON.parse(raw).value, 'unsaved')
  session.rebase({ value: 'disk', version: 'disk' }, true)
  await session.persist()
  assert.equal(raw, null)
  assert.equal(session.value, 'disk')
  assert.equal(session.contentCount, characterCount('disk'), 'Rebase invalidates derived count')
  await session.finish()

  // Moving a file flushes the old session first. A failed recovery write must keep the prior snapshot.
  const previousAddress = '/backstage/主线/旧名.md'
  const nextAddress = '/backstage/主线/新名.md'
  const snapshots = new Map()
  let rejectNewDraft = true
  const drafts = {
    read: async () => null,
    write: async (value, key) => {
      if (snapshots.has(key) && rejectNewDraft) throw new Error('恢复草稿写入失败')
      if (value === null) snapshots.delete(key)
      else snapshots.set(key, value)
    },
  }
  const previous = new DocumentSession(root, previousAddress, { value: '正文', version: 'v1' }, async (value, version) => {
    if (version === 'v1') previous.change('保存期间继续写')
    return { value, version: 'v2' }
  }, undefined, drafts)
  await previous.whenReady()
  const revision = previous.getRevision()
  previous.change('改名时的正文')
  assert.ok(previous.getRevision() > revision)
  await assert.rejects(previous.flush(), /恢复草稿写入失败/)
  assert.equal(previous.value, '保存期间继续写')
  assert.equal(JSON.parse(snapshots.get(previousAddress)).value, '改名时的正文')
  rejectNewDraft = false
  await previous.persist()
  const recovered = JSON.parse(snapshots.get(previousAddress))
  assert.equal(recovered.value, '保存期间继续写')
  assert.equal(recovered.baseline.version, 'v2')
  await previous.flush()
  assert.equal(snapshots.size, 0)
  const moved = new DocumentSession(root, nextAddress, previous.baseline, async value => ({ value, version: 'v3' }), undefined, drafts)
  await moved.whenReady()
  moved.change('改名后继续写')
  await moved.persist()
  assert.deepEqual([...snapshots.keys()], [nextAddress])
  await moved.finish()
  assert.equal(snapshots.size, 0)

  let tempRaw = null, tempWrites = 0
  const temp = new DocumentSession(root, 'temporary', { value: '', version: '' }, async () => { throw new Error('temporary must never formally save') }, undefined, { read: async () => tempRaw, write: async value => { tempWrites++; tempRaw = value } }, 20, true)
  await temp.whenReady()
  temp.configure(20, true)
  temp.change('\ud800 \udc00😀\r\n中')
  assert.equal(temp.contentCount, 3, 'Composition and whitespace surrogate joining retain exact counts')
  for (let i = 0; i < 100; i++) temp.change('temporary ' + i)
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(tempWrites, 0, 'Composition must pause autosave')
  temp.configure(20, false)
  await temp.flush()
  assert.equal(tempWrites, 1)
  assert.equal(temp.status, 'clean')
  await temp.finish()

  let inputWrites = 0
  const input = new DocumentSession(root, 'composition', { value: '原文', version: 'v1' }, async value => { inputWrites++; return { value, version: 'saved' } }, undefined, { read: async () => null, write: async () => {} }, 20)
  await input.whenReady()
  input.setComposing(true)
  input.reconcile({ value: '外部版本', version: 'v2' })
  assert.equal(input.value, '原文', 'An external update replaced a composing document')
  assert.equal(input.baseline.version, 'v1', 'An external update advanced the baseline during composition')
  input.change('原文和最终中文')
  await assert.rejects(input.flush(), /输入法候选/)
  assert.equal(inputWrites, 0, 'Flush persisted unfinished input as a completed save')
  input.setComposing(false)
  assert.equal(input.value, '原文和最终中文')
  assert.equal(input.status, 'conflict', 'Composition plus an external update must retain local input and expose a conflict')
  input.rebase({ value: '外部版本', version: 'v2' }, true)
  input.setComposing(true)
  input.reconcile({ value: '后来版本', version: 'v3' })
  input.setComposing(false)
  assert.equal(input.value, '后来版本', 'Cancelled input without local edits did not accept the deferred update')
  await input.finish()

  let corruptWrites = 0
  const broken = new DocumentSession(root, 'broken', { value: '', version: '' }, async value => ({ value, version: '' }), undefined, { read: async () => '{invalid', write: async () => { corruptWrites++ } })
  await assert.rejects(broken.whenReady())
  await assert.rejects(broken.persist())
  assert.equal(corruptWrites, 0, 'A failed draft read must never delete the original')

  const { readAnnotations, saveAnnotations } = require('../src/main/project/annotation-store.ts')
  const { saveEditorDraft, readEditorDraft } = require('../src/main/project/editor-draft-store.ts')
  const { ANNOTATIONS_KEY } = require('../src/shared/manuscript-annotations.ts')
  const note = { id: 'a', path: '/fiction/第一章.md', from: 1, line: 1, column: 2, comment: '克制', original: '我', quote: '我', resolved: false, detached: false }
  const initial = readAnnotations(root)
  assert.deepEqual(initial.value, [])
  const version = saveAnnotations(root, { version: initial.version, value: [note] })
  const other = fs.mkdtempSync(path.join(root, 'other-'))
  assert.deepEqual(readAnnotations(other).value, [])
  assert.throws(() => saveAnnotations(root, initial), /已在外部更改/)
  for (const value of [[note, note], [{ ...note, path: '/fiction/../private' }], [{ ...note, from: -1 }]]) {
    assert.throws(() => saveAnnotations(root, { version, value }), /格式无效/)
  }
  assert.deepEqual(readAnnotations(root), { version, value: [note] })
  const draft = JSON.stringify({ value: [note], baseline: initial })
  saveEditorDraft(root, ANNOTATIONS_KEY, draft)
  assert.equal(readEditorDraft(root, ANNOTATIONS_KEY), draft)
  saveEditorDraft(root, ANNOTATIONS_KEY, null)
  assert.equal(readEditorDraft(root, ANNOTATIONS_KEY), null)
  const notesFile = path.join(root, 'annotations.json')
  fs.writeFileSync(notesFile, 'corrupt')
  assert.throws(() => saveAnnotations(root, { version, value: [] }))
  assert.equal(fs.readFileSync(notesFile, 'utf8'), 'corrupt')

  // Worst JSON escaping at the full formal manuscript limit must remain recoverable.
  const content = '\u0001'.repeat(MAX_MANUSCRIPT_BYTES)
  const baseline = '基线😀'
  const ref = saveDocumentDraft(root, '/fiction/capacity.md', { content, digest: 'version', baseline, editRevision: 100 })
  const restored = readDocumentDraft(root, '/fiction/capacity.md')
  assert.equal(restored.content, content)
  assert.equal(restored.baseline, baseline)
  const object = path.join(root, 'editor-drafts/objects', ref + '.txt')
  const mtime = fs.statSync(object).mtimeMs
  let baselineReads = 0
  const originalRead = fs.readFileSync
  fs.readFileSync = (file, ...args) => { if (file === object) baselineReads++; return originalRead(file, ...args) }
  try { saveDocumentDraft(root, '/fiction/capacity.md', { content: 'last', digest: 'version', baselineRef: ref, editRevision: 101 }) }
  finally { fs.readFileSync = originalRead }
  assert.equal(baselineReads, 0, 'A reference-only snapshot must not reread the baseline')
  assert.equal(fs.statSync(object).mtimeMs, mtime)
  assert.equal(readDocumentDraft(root, '/fiction/capacity.md').baseline, baseline)
  assert.throws(() => saveDocumentDraft(root, '/fiction/capacity.md', { content: 'x'.repeat(MAX_MANUSCRIPT_BYTES + 1), digest: 'version', baseline: '' }), /32 MiB/)
  assert.equal(readDocumentDraft(root, '/fiction/capacity.md').content, 'last')
  const { getProjectVfs } = require('../src/main/project/project-vfs.ts')
  const manuscriptPath = path.join(root, 'vfs/fiction/capacity.md')
  const vfs = await getProjectVfs(root)
  const address = '/fiction/capacity.md'
  await vfs.transaction(address, async tx => {
    await tx.declare(address, 'file')
    await tx.edit(address, content)
  })
  assert.equal((await vfs.read(address, 1, -1)).text, content)
  await assert.rejects(vfs.transaction(address, tx => tx.edit(address, 'x'.repeat(MAX_MANUSCRIPT_BYTES + 1))), error => error.code === 'INVALID_FORMAT')
  assert.equal(fs.statSync(manuscriptPath).size, MAX_MANUSCRIPT_BYTES)
  const before = readDocumentDraft(root, '/fiction/capacity.md')
  const atomic = require('write-file-atomic'), original = atomic.sync
  atomic.sync = (file, ...args) => { if (file.endsWith('.json')) throw new Error('snapshot EIO'); return original(file, ...args) }
  try { assert.throws(() => saveDocumentDraft(root, '/fiction/capacity.md', { content: 'failed', digest: 'new', baseline: 'new' }), /EIO/) }
  finally { atomic.sync = original }
  assert.deepEqual(readDocumentDraft(root, '/fiction/capacity.md'), before)
  fs.writeFileSync(object, 'corrupt')
  assert.throws(() => readDocumentDraft(root, '/fiction/capacity.md'), /损坏/)
  assert.throws(() => saveDocumentDraft(root, '/fiction/capacity.md', { content: 'x', digest: 'v', baselineRef: '../../outside' }), /引用无效/)
  console.log('Verified DocumentSession: 100 inputs -> 1 formal write + 1 recovery snapshot + 1 cleanup; edit revisions, composition, edits during save, conflicts, cached content count, clean flushes and reverted draft cleanup, 32 MiB worst-escaped recovery, baseline reference reuse, atomic failures and corruption rejection.')
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => fs.rmSync(root, { recursive: true, force: true }))
