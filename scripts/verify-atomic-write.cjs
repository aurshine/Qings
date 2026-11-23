const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
require('./register-typescript.cjs')
const writer = require('../src/main/desktop/atomic-write.ts')
const drafts = require('../src/main/project/editor-draft-store.ts')
const plots = require('../src/main/project/plot-service.ts')

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-atomic-write-'))
  const original = { rename: fs.rename, renameSync: fs.renameSync, write: fs.write, writeSync: fs.writeSync }
  const failure = (code, syscall) => Object.assign(new Error('injected ' + code), { code, syscall })
  try {
    for (const name of ['memory.md', 'ui-state.json', 'metadata.json', 'session.json']) {
      const file = path.join(root, name)
      fs.writeFileSync(file, 'valid old content')
      let attempts = 0
      fs.rename = (_source, _target, callback) => { attempts++; callback(failure('EBUSY', 'rename')) }
      await assert.rejects(writer.writeBinaryFileAtomic(file, Buffer.from('replacement')), /injected EBUSY/)
      assert.equal(attempts, 5)
      fs.renameSync = () => { throw failure('EPERM', 'rename') }
      assert.throws(() => writer.writeTextFileAtomicSync(file, 'replacement'), /injected EPERM/)
      assert.equal(fs.readFileSync(file, 'utf8'), 'valid old content', name + ' was truncated after rename failure')
      fs.rename = original.rename; fs.renameSync = original.renameSync
      fs.write = (...args) => {
        const callback = args.pop()
        original.write(...args, () => callback(failure('EIO', 'write')))
      }
      await assert.rejects(writer.writeBinaryFileAtomic(file, Buffer.from('partial replacement')), /injected EIO/)
      fs.write = original.write
      fs.writeSync = (...args) => { original.writeSync(...args); throw failure('EIO', 'write') }
      assert.throws(() => writer.writeTextFileAtomicSync(file, 'partial replacement'), /injected EIO/)
      fs.writeSync = original.writeSync
      assert.equal(fs.readFileSync(file, 'utf8'), 'valid old content', name + ' was damaged by an interrupted write')
    }
    const fresh = path.join(root, 'first-create.json')
    fs.rename = (_source, _target, callback) => callback(failure('EACCES', 'rename'))
    await assert.rejects(writer.writeBinaryFileAtomic(fresh, Buffer.from('first')), /injected EACCES/)
    assert.equal(fs.existsSync(fresh), false, 'Failed first creation left partial metadata')
    let retries = 0
    fs.rename = (...args) => { if (++retries < 3) args.at(-1)(failure('EBUSY', 'rename')); else original.rename(...args) }
    await writer.writeBinaryFileAtomic(fresh, Buffer.from('first valid'))
    assert.equal(fs.readFileSync(fresh, 'utf8'), 'first valid')
    fs.rename = original.rename

    const raw = JSON.stringify({ value: 'unsaved', baseline: { value: 'old', version: 'version' } })
    drafts.saveEditorDraft(root, '/memory/memory.md', raw)
    assert.equal(drafts.readEditorDraft(root, '/memory/memory.md'), raw)
    assert.equal(drafts.readEditorDraft(root, '/skill/memory/SKILL.md'), null)
    const other = path.join(root, 'other'); fs.mkdirSync(other)
    assert.equal(drafts.readEditorDraft(other, '/memory/memory.md'), null)
    drafts.saveEditorDraft(root, '/memory/memory.md', null)
    assert.equal(drafts.readEditorDraft(root, '/memory/memory.md'), null)
    const chain = (await plots.createPlotSketchChain(root, { title: '链' })).value.chain
    const oldContent = 'old'
    const nextContent = 'AI'
    const before = (await plots.createPlotSketch(root, { chainId: chain.id, title: '草图', content: oldContent, type: '剧情' })).value.sketch
    if (process.platform === 'win32') {
      const diskPath = path.join(root, '.Qings', 'vfs', before.path)
      const oldBytes = fs.readFileSync(diskPath)
      const kernel = require('koffi').load('kernel32.dll')
      const open = kernel.func('intptr_t __stdcall CreateFileW(str16, uint32_t, uint32_t, void *, uint32_t, uint32_t, void *)')
      const close = kernel.func('int __stdcall CloseHandle(intptr_t)')
      // An existing reader which denies delete sharing must keep its bytes.
      const exclusiveReader = open(diskPath, 0x80000000, 1, null, 3, 0, null)
      assert.notEqual(exclusiveReader, -1)
      try {
        const { replaceResourceFileSync } = require('../src/main/desktop/replace-resource-file.ts')
        assert.throws(() => replaceResourceFileSync(diskPath, 'blocked'), /ReplaceFileW.*Win32 32/)
        await assert.rejects(plots.updatePlotSketch(root, { path: before.path, content: 'blocked', expectedDigest: before.digest }))
        assert.deepEqual(fs.readFileSync(diskPath), oldBytes)
      } finally { close(exclusiveReader) }
      // Node opens this reader with FILE_SHARE_DELETE. It should retain the old
      // file while a new open by name sees the complete updated sketch.
      const reader = fs.openSync(diskPath, 'r')
      try {
        const entries = fs.readdirSync(path.dirname(diskPath)).sort()
        const saved = await plots.updatePlotSketch(root, { path: before.path, content: '共享读取中保存', expectedDigest: before.digest })
        assert.deepEqual(fs.readdirSync(path.dirname(diskPath)).sort(), entries, 'Successful replacement left a temporary file or backup')
        assert.deepEqual(fs.readFileSync(reader), oldBytes)
        assert.ok(fs.readFileSync(diskPath, 'utf8').includes('共享读取中保存'))
        const restored = await plots.updatePlotSketch(root, { path: before.path, content: oldContent, expectedDigest: saved.value.sketch.digest })
        assert.equal(restored.value.sketch.digest, before.digest)
      } finally { fs.closeSync(reader) }
    }
    const { value: updated } = await plots.updatePlotSketch(root, { path: before.path, content: nextContent, title: '修订草图', expectedDigest: before.digest })
    const current = await plots.readPlotSketch(root, updated.sketch.id)
    await assert.rejects(plots.updatePlotSketch(root, { path: current.path, content: 'stale UI', expectedDigest: before.digest }), error => error.code === 'CONFLICT')
    assert.equal(current.content, nextContent)
    assert.equal(current.title, '修订草图')
    console.log('Verified atomic rename locks, interrupted writes, first creation, retries, project draft isolation, and real plot digest conflicts.')
  } finally {
    Object.assign(fs, original)
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
