const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function verify() {
  const runtime = await loadPiFixture("export { ConversationSession, releaseProjectConversations } from './src/main/llm/conversation/conversation-session'; export { saveChatAssets } from './src/main/sessions/chat-session-store'; export { openPiSession } from './src/main/sessions/pi-session-store'; export { buildUserAiContent } from './src/renderer/src/features/chat/chat-state'; export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime';", 'chat-images')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-chat-images-'))
  try {
    let owner = await runtime.ConversationSession.open(root, 'image-session')
    const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNXsAAAAASUVORK5CYII='
    const image = { id: 'upload-id', assetId: 'asset-id', name: 'image-1', originalName: 'reference.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,' + base64, size: Buffer.from(base64, 'base64').length }
    const initialSave = await runtime.saveChatAssets(root, owner.id, [image])
    assert.equal(initialSave.success, true, initialSave.error)
    assert.equal((await runtime.saveChatAssets(root, owner.id, [{ ...image, size: 2 }])).success, false)
    const user = { role: 'user', id: 'draft', content: '请按参考图设计', images: [image], timestamp: 1 }
    const content = runtime.buildUserAiContent(user)
    assert.equal(content[0].type, 'image_asset')
    assert.equal(JSON.stringify(content).includes('base64'), false)
    const { dataUrl, ...metadata } = image
    const withAttachments = images => ({ bodyParts: [{ type: 'text', text: user.content }], attachedImageIds: images.map(image => image.assetId), images })
    await assert.rejects(owner.start('unbound-image', { content }, { images: [metadata] }), /缺少本轮图片/)
    const input = await owner.start('image-request', { content }, withAttachments([metadata]))
    assert.equal(input.content.at(-1).type, 'image')
    assert.equal(input.content.at(-1).data, base64)
    const nativeId = owner.manager.appendMessage(input)
    await owner.finish('completed')
    const loaded = await owner.load()
    assert.equal(loaded.messages[0].id, nativeId)
    assert.equal(loaded.messages[0].images[0].dataUrl, dataUrl)
    assert.equal(loaded.messages[0].images[0].originalName, 'reference.png')
    assert.equal(loaded.messages[0].requestId, 'image-request')
    assert.equal(JSON.stringify(owner.manager.getEntries().filter(e => e.type === 'custom')).includes('base64'), false)
    await owner.fork(nativeId)
    await owner.setTitle('参考图')
    const released = owner
    runtime.releaseProjectConversations(root)
    owner = await runtime.ConversationSession.open(root, released.id)
    assert.notEqual(owner, released)
    assert.equal((await owner.load()).title, '参考图')
    const siblingInput = await owner.start('image-sibling', { content }, withAttachments([metadata]))
    assert.equal(siblingInput.content.at(-1).data, base64, 'Reopened sibling branch could not reuse the original session asset')
    owner.manager.appendMessage(siblingInput)
    await owner.finish('completed')
    assert.equal((await owner.select(nativeId)).messages[0].images[0].dataUrl, dataUrl, 'Branch switch lost the original image')

    // Pi persists the model-sized image, which must never replace the upload asset.
    const utils = path.resolve('node_modules/@earendil-works/pi-coding-agent/dist/utils')
    const { loadPhoton } = await import(pathToFileURL(path.join(utils, 'photon.js')).href)
    const { processImage } = await import(pathToFileURL(path.join(utils, 'image-process.js')).href)
    const photon = await loadPhoton()
    assert.ok(photon, 'Pi image processor unavailable')
    const raster = new photon.PhotonImage(new Uint8Array(4 * 4 * 4).fill(255), 4, 4)
    const originalBytes = Buffer.from(raster.get_bytes())
    raster.free()
    const upload = { ...image, id: 'large-upload', assetId: 'large-asset', size: originalBytes.length, dataUrl: 'data:image/png;base64,' + originalBytes.toString('base64') }
    const resized = await processImage(originalBytes, 'image/png', { resizeOptions: { maxWidth: 1, maxHeight: 1 } })
    assert.ok(resized.ok && resized.data !== originalBytes.toString('base64'), 'Fixture did not resize the image')
    await owner.fork(nativeId)
    assert.equal((await runtime.saveChatAssets(root, owner.id, [upload])).success, true)
    const { dataUrl: originalDataUrl, ...uploadMetadata } = upload
    await owner.start('resized-request', { content: runtime.buildUserAiContent({ ...user, images: [upload] }) }, withAttachments([uploadMetadata]))
    const resizedId = owner.manager.appendMessage({ role: 'user', content: [{ type: 'image', data: resized.data, mimeType: resized.mimeType }], timestamp: Date.now() })
    await owner.finish('completed')
    const restored = (await owner.load()).messages[0].images[0]
    const savedAgain = await runtime.saveChatAssets(root, owner.id, [restored])
    assert.equal(savedAgain.success, true, savedAgain.error)
    assert.equal(restored.dataUrl, originalDataUrl, 'History used model-sized bytes as the original upload')
    assert.equal(restored.mimeType, upload.mimeType)
    assert.equal(restored.size, upload.size)
    await owner.fork(resizedId)
    const retry = await owner.start('resized-retry', { content: runtime.buildUserAiContent({ ...user, images: [restored] }) }, withAttachments([uploadMetadata]))
    assert.equal(retry.content.at(-1).data, originalBytes.toString('base64'), 'Retry did not reuse original bytes')
    owner.manager.appendMessage(retry)
    await owner.finish('completed')
    const omittable = { ...image, id: 'omit-id', assetId: 'omit-asset' }
    assert.equal((await runtime.saveChatAssets(root, owner.id, [omittable])).success, true)
    const { dataUrl: _omittableData, ...omittableMetadata } = omittable
    await owner.start('omitted-image', { content: runtime.buildUserAiContent({ ...user, images: [omittable, upload] }) }, withAttachments([omittableMetadata, uploadMetadata]))
    owner.manager.appendMessage({ role: 'user', content: [{ type: 'image', data: resized.data, mimeType: resized.mimeType }], timestamp: Date.now() })
    await owner.finish('completed')
    const attachments = (await owner.load()).messages.filter(message => message.role === 'user').at(-1).images
    assert.deepEqual(attachments.map(attachment => attachment.assetId), [omittable.assetId, upload.assetId], 'Omitted model image shifted upload identities')
    assert.deepEqual(attachments.map(attachment => attachment.dataUrl), [dataUrl, originalDataUrl])
    assert.equal((await runtime.saveChatAssets(root, owner.id, [{ ...upload, assetId: image.assetId }])).success, false, 'Conflicting bytes overwrote an existing asset')
    await owner.delete()
    assert.equal(fs.existsSync(path.join(root, 'chat/assets/image-session')), false)

    const structured = await runtime.ConversationSession.open(root, 'structured-images')
    const createImage = (id, color) => {
      const frame = new photon.PhotonImage(Uint8Array.from([...color, 255]), 1, 1)
      const data = Buffer.from(frame.get_bytes())
      frame.free()
      return { ...image, id, assetId: id, size: data.length, dataUrl: 'data:image/png;base64,' + data.toString('base64') }
    }
    const red = createImage('red', [255, 0, 0])
    const blue = createImage('blue', [0, 0, 255])
    const green = createImage('green', [0, 255, 0])
    assert.equal((await runtime.saveChatAssets(root, structured.id, [red, blue, green])).success, true)
    const text = text => ({ type: 'text', text })
    const ref = image => ({ type: 'image_reference', assetId: image.assetId })
    const asset = ({ assetId, mimeType }) => ({ type: 'image_asset', assetId, mimeType })
    const presentation = (bodyParts, attached, ordered) => ({ bodyParts, attachedImageIds: attached.map(image => image.assetId),
      images: ordered.map(({ dataUrl, ...image }) => image) })
    const fixture = await modelFixture()
    const calls = []
    let hold
    const model = await projectModelFixture(fixture.descriptor, context => {
      calls.push(context.messages.findLast(message => message.role === 'user').content)
      if (hold) {
        const first = hold
        hold = undefined
        first.started.resolve()
        return first.stream
      }
      return fixture.stream(fixture.assistant('已收到'))
    })
    const turn = async (request, bodyParts, attached, ordered) => {
      const input = await structured.start(request, { content: [text('renderer placeholder'), ...ordered.map(asset)] }, presentation(bodyParts, attached, ordered))
      await structured.runTurn({ model, prompt: { text: '测试图片', skills: [] }, projectMemory: '', input, tools: [] })
      await structured.finish('completed')
      return (await structured.load()).messages.filter(message => message.role === 'user').at(-1)
    }
    const first = await turn('new-images', [text('先查看'), ref(blue), text('，再查看'), ref(red)], [red, blue], [blue, red])
    assert.deepEqual(first.images.map(image => image.name), ['图 1', '图 2'])
    assert.equal(first.content, '先查看〔图 2〕，再查看〔图 1〕', 'First mention order must not determine new attachment numbers')
    const parts = [text('服装取自'), ref(blue), text('，构图取自'), ref(red), text('，再查看'), ref(blue)]
    const reused = await turn('referenced-images', parts, [], [blue, red])
    assert.equal(reused.content, '服装取自〔图 2〕，构图取自〔图 1〕，再查看〔图 2〕')
    assert.deepEqual(reused.bodyParts, parts)
    assert.deepEqual(reused.attachedImageIds, [])
    assert.deepEqual(calls.at(-1).map(block => block.type === 'text' ? block.text : block.data), [
      reused.content, '〔图 2〕', blue.dataUrl.split(',')[1], '〔图 1〕', red.dataUrl.split(',')[1],
    ], 'Model content did not pair stable labels with same-name image bytes')
    const journal = runtime.openPiSession(root, structured.id)
    assert.deepEqual(journal.getEntry(reused.id).message.content, calls.at(-1), 'Native journal lost the model label order')
    await structured.fork(reused.id)
    const retried = await turn('referenced-retry', parts, [], [blue, red])
    assert.deepEqual(retried.images.map(image => image.name), ['图 2', '图 1'])
    await structured.fork(first.id)
    const sibling = await turn('sibling-image', [], [green], [green])
    assert.equal(sibling.content, '')
    assert.equal(sibling.images[0].name, '图 3')
    assert.deepEqual(calls.at(-1).map(block => block.type), ['text', 'image'], 'Image-only input added an empty model text block')
    const copy = await structured.branchSession((await structured.load()).messages.at(-1).branchPointId)
    assert.equal(copy.nextImageNumber, 4)
    assert.equal(copy.messages[0].images[0].name, '图 3', 'Fork renumbered a sparse image label')
    assert.equal(fs.existsSync(path.join(root, 'chat/assets', copy.id, 'red.png')), false)
    assert.equal((await structured.select(retried.id)).nextImageNumber, 4)
    await assert.rejects(structured.start('other-branch', { content: [asset(green)] }, presentation([ref(green)], [green], [green])), /当前会话分支/)
    await assert.rejects(structured.start('mismatched-order', { content: [asset(red), asset(blue)] }, presentation(parts, [], [blue, red])), /不匹配/)
    const beforeFailure = calls.length
    await assert.rejects(runtime.runPiSession(model, '测试图片', { role: 'user', timestamp: Date.now(), content: [text('见〔图 2〕'),
      { type: 'image', mimeType: 'image/png', data: '' }] }, [], undefined, undefined, { promptSkills: [], imageLabels: ['图 2'] }), /图片处理失败/)
    assert.equal(calls.length, beforeFailure, 'A turn with an omitted image went to the model')
    await structured.delete()
    runtime.releaseProjectConversations(root)
    const independent = await runtime.ConversationSession.open(root, copy.id)
    assert.equal((await independent.load()).messages[0].images[0].dataUrl, green.dataUrl)
    const start = await independent.start('image-steering', { content: [asset(green)] }, presentation([ref(green)], [], [green]))
    const { createAssistantMessageEventStream } = await import('@earendil-works/pi-ai')
    const waiting = hold = { stream: createAssistantMessageEventStream(), started: Promise.withResolvers() }
    const running = independent.runTurn({ model, prompt: { text: '图片', skills: [] }, projectMemory: '', input: start, tools: [] })
    await waiting.started.promise
    await independent.steer({ sessionId: copy.id, requestId: 'image-steering', id: 'steered-picture',
      input: { content: [asset(green)] }, inputMetadata: presentation([text('补充'), ref(green)], [], [green]) })
    const answer = fixture.assistant('第一张图片')
    waiting.stream.push({ type: 'done', reason: 'stop', message: answer })
    waiting.stream.end(answer)
    await running
    independent.finish('completed')
    const extra = (await independent.load()).messages.find(message => message.steeringId === 'steered-picture')
    assert.equal(extra.content, '补充〔图 3〕')
    assert.equal(extra.images[0].dataUrl, green.dataUrl)
    assert.deepEqual(calls.at(-1).map(block => block.type === 'text' ? block.text : block.type), ['补充〔图 3〕', '〔图 3〕', 'image'])
    const missingPoint = (await independent.load()).messages.at(-1).branchPointId
    const files = () => fs.readdirSync(path.join(root, 'pi/sessions')).sort()
    const beforeCopy = files()
    fs.unlinkSync(path.join(root, 'chat/assets', copy.id, 'green.png'))
    await assert.rejects(independent.branchSession(missingPoint))
    assert.deepEqual(files(), beforeCopy, 'Missing image left an incomplete copy')
    assert.equal(independent.manager.getLeafId(), missingPoint)
    console.log('Verified assets, same-name image bindings and bytes at the model, journal replay, stable branch labels and omission rejection.')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
