const assert = require('assert').strict
require('./register-typescript.cjs')

const { chatInputMetadataSchema } = require('../src/main/sessions/chat-input-schema.ts')
const { parseSchema } = require('../src/shared/pi-schema.ts')

// Validate the actual persisted input boundary; Pi owns messages and session trees.
assert.deepEqual(parseSchema(chatInputMetadataSchema, {}), {})
const presentation = { sourceText: '检查场景', resolvedContext: '正文引用' }
assert.deepEqual(parseSchema(chatInputMetadataSchema, presentation), presentation)
assert.throws(() => parseSchema(chatInputMetadataSchema, { ...presentation, unexpectedField: [] }))
assert.throws(() => parseSchema(chatInputMetadataSchema, { sourceText: 1 }))
assert.throws(() => parseSchema(chatInputMetadataSchema, { resolvedContext: null }))

console.log('Verified persisted chat input metadata: valid presentation fields, rejected unknown fields and invalid types.')

async function verifyTurnInput() {
  const fs = require('node:fs')
  const path = require('node:path')
  const os = require('node:os')
  require('./register-typescript.cjs')
  const { resolveTurnInput, saveChatImageAssets } = require('../src/main/sessions/chat-image-assets.ts')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-turn-input-'))
  try {
    assert.deepEqual(resolveTurnInput(root, 'test', { content: 'text' }).content, 'text')
    for (const invalid of [{ role: 'assistant', content: 'old' }, { content: 'text', tool_calls: [] }, { content: 'text', runtimeEntries: [] }, { content: [{ type: 'image_url', image_url: { url: 'https://private.test/image' } }] }, { content: [{ type: 'image', data: 'YQ==', mimeType: 'image/png' }] }, { content: [] }]) assert.throws(() => resolveTurnInput(root, 'test', invalid))
    await assert.rejects(saveChatImageAssets(root, 'test', [{ assetId: 'invalid', mimeType: 'image/png', dataUrl: 'data:image/png;base64,YQ==', size: 1 }]), /图片格式无效/)
    const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNXsAAAAASUVORK5CYII='
    const image = { assetId: 'asset', mimeType: 'image/png', dataUrl: 'data:image/png;base64,' + base64, size: Buffer.from(base64, 'base64').length }
    await saveChatImageAssets(root, 'test', [image])
    const block = { type: 'image_asset', assetId: 'asset', mimeType: 'image/png' }
    assert.deepEqual(resolveTurnInput(root, 'test', { content: [{ type: 'text', text: '看图' }, block] }).content, [{ type: 'text', text: '看图' }, { type: 'image', mimeType: 'image/png', data: base64 }])
    assert.throws(() => resolveTurnInput(root, 'test', { content: [ { ...block, assetId: '../outside' } ] }), /无效/)
    assert.throws(() => resolveTurnInput(root, 'other', { content: [block] }), /ENOENT/)
    assert.throws(() => resolveTurnInput(root, 'test', { content: Array(7).fill(block) }), /最多/)
    fs.writeFileSync(path.join(root, '.Qings/chat/assets/test/asset.png'), Buffer.alloc(10 * 1024 * 1024 + 1))
    assert.throws(() => resolveTurnInput(root, 'test', { content: [block] }), /大小/)
    console.log('Verified single-turn input, rejection of all model-history protocols, native image dereference, project isolation and upload limits.')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

verifyTurnInput().catch(error => { console.error(error); process.exitCode = 1 })
