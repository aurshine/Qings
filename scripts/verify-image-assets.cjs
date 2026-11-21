const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { performance } = require('node:perf_hooks')
require('./register-typescript.cjs')
const { decodeImageDataUrl, readImageAsset, inspectImage } = require('../src/main/project/image-asset.ts')
const background = require('../src/main/project/project-background-store.ts')
const chat = require('../src/main/sessions/chat-image-assets.ts')
const { MAX_IMAGE_BYTES } = require('../src/shared/image-limits.ts')
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNXsAAAAASUVORK5CYII='
const dataUrl = 'data:image/png;base64,' + png
const attachment = { assetId: 'picture', mimeType: 'image/png', dataUrl, size: Buffer.from(png, 'base64').length }

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-image-boundary-'))
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-image-outside-'))
  const original = { readSync: fs.readSync, rename: fs.rename, write: fs.write }
  try {
    assert.equal(inspectImage(Buffer.from(png, 'base64')), 'image/png')
    assert.equal(inspectImage(Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')), 'image/gif')
    assert.equal(inspectImage(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')), 'image/webp')
    assert.throws(() => decodeImageDataUrl('data:image/svg+xml;base64,YQ=='), /格式/)
    assert.throws(() => decodeImageDataUrl(dataUrl, 'image/jpeg'), /格式/)
    const oversized = 'data:image/png;base64,' + 'A'.repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 100)
    const from = Buffer.from
    let allocations = 0
    Buffer.from = (...args) => { if (args[1] === 'base64') allocations++; return from(...args) }
    try { assert.throws(() => decodeImageDataUrl(oversized), /大小/); assert.equal(allocations, 0) }
    finally { Buffer.from = from }
    const hugeDimensions = Buffer.from(png, 'base64'); hugeDimensions.writeUInt32BE(8193, 16)
    assert.throws(() => inspectImage(hugeDimensions), /尺寸超限/)
    assert.throws(() => inspectImage(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), /尺寸头部/)
    await background.writeProjectBackground(root, dataUrl)
    for (const syscall of ['write', 'rename']) {
      fs[syscall] = (...args) => args.at(-1)(Object.assign(new Error('injected failure'), { code: 'EIO', syscall }))
      await assert.rejects(background.writeProjectBackground(root, dataUrl), /injected/)
      fs[syscall] = original[syscall]
      assert.equal(background.readProjectBackground(root), dataUrl, `${syscall} failure damaged the old background`)
    }
    const large = path.join(root, 'large.png')
    const fd = fs.openSync(large, 'w'); fs.ftruncateSync(fd, MAX_IMAGE_BYTES + 1); fs.closeSync(fd)
    let reads = 0
    fs.readSync = (...args) => { reads++; return original.readSync(...args) }
    assert.throws(() => readImageAsset(root, large), /大小/)
    assert.equal(reads, 0, 'Oversized file was read before stat rejection')
    fs.readSync = original.readSync
    const backgroundDir = path.join(root, '.Qings/background')
    await background.clearProjectBackground(root); fs.rmdirSync(backgroundDir)
    fs.symlinkSync(outside, backgroundDir, 'junction')
    assert.throws(() => background.readProjectBackground(root), /链接/)
    await assert.rejects(background.writeProjectBackground(root, dataUrl), /链接/)
    await assert.rejects(background.clearProjectBackground(root), /链接/)
    fs.unlinkSync(backgroundDir)
    await chat.saveChatImageAssets(root, 'one', [attachment])
    await chat.saveChatImageAssets(root, 'two', [attachment])
    const block = { type: 'image_asset', assetId: 'picture', mimeType: 'image/png' }
    const input = { content: [block] }
    assert.equal(chat.resolveTurnInput(root, 'one', input).content[0].data, png)
    assert.equal(chat.resolveTurnInput(root, 'one', input).content[0].data, png, 'Another branch lost its shared asset')
    await chat.deleteChatImageAssets(root, 'one')
    assert.equal(chat.resolveTurnInput(root, 'two', input).content[0].data, png, 'Deleting a session deleted another session asset')
    const chatDir = path.join(root, '.Qings/chat/assets/linked')
    fs.symlinkSync(outside, chatDir, 'junction')
    await assert.rejects(chat.saveChatImageAssets(root, 'linked', [attachment]), /链接/)
    assert.throws(() => chat.resolveTurnInput(root, 'linked', input), /链接/)
    await assert.rejects(chat.deleteChatImageAssets(root, 'linked'), /链接/)
    assert.deepEqual(fs.readdirSync(outside), [])
    fs.unlinkSync(chatDir)
    await assert.rejects(chat.saveChatImageAssets(root, '../escape', [attachment]), /会话 ID/)
    const padded = Buffer.alloc(MAX_IMAGE_BYTES); Buffer.from(png, 'base64').copy(padded)
    fs.writeFileSync(path.join(root, '.Qings/chat/assets/two/picture.png'), padded)
    reads = 0; fs.readSync = (...args) => { reads++; return original.readSync(...args) }
    assert.throws(() => chat.resolveTurnInput(root, 'two', { content: [block, block, block] }), /大小超限/)
    assert.equal(reads, 0, 'Aggregate oversized turn read bodies before rejection')
    fs.readSync = original.readSync
    const start = performance.now()
    const encoded = readImageAsset(root, '.Qings/chat/assets/two/picture.png').data.toString('base64')
    console.log(JSON.stringify({ device: os.cpus()[0].model, sampleBytes: padded.length, encodedChars: encoded.length, readEncodeMs: +(performance.now() - start).toFixed(2) }))
    console.log('Verified early byte/dimension limits, guarded image paths, atomic background failures, session-scoped deletion, shared branch reads and bounded native encoding.')
  } finally { Object.assign(fs, original); fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
