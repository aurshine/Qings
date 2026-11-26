const assert = require('assert').strict
require('./register-typescript.cjs')
const { createMentionResolver, formatMention, mentionPathQuery, parseMentions, resolveMentionsToContext } = require('../src/renderer/src/features/chat/mentionResolver.ts')

assert.deepEqual(mentionPathQuery(''), { directory: '/', prefix: '' })
assert.deepEqual(mentionPathQuery('/fic'), { directory: '/', prefix: 'fic' })
assert.deepEqual(mentionPathQuery('/fiction/有 空格/第'), { directory: '/fiction/有 空格', prefix: '第' })
assert.deepEqual(mentionPathQuery('/memory/资料/'), { directory: '/memory/资料', prefix: '' })
assert.equal(formatMention('/fiction/有 空格/', true), '@"/fiction/有 空格/')
assert.equal(formatMention('/fiction/第@一章.md'), '@"/fiction/第@一章.md"')
const paths = ['/fiction/有 空格', '/backstage/主线/开场.md', '/skill/skill-a/SKILL.md', '/memory/第@一页.md']
assert.deepEqual(parseMentions(paths.map(path => formatMention(path)).join(' ')), paths)

const image = { id: 'i1', assetId: 'asset1', name: 'image-1', originalName: '参考 图.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', size: 1 }
global.window = { electronAPI: new Proxy({}, { get: () => () => { throw new Error('Resource mentions must not read contents') } }) }

;(async () => {
  const { prepareChatTurnContext } = require('../src/renderer/src/features/chat/chat-turn-context.ts')
  const { MAX_TURN_IMAGES } = require('../src/shared/image-limits.ts')
  const history = [{ role: 'user', images: [image] }]
  const upload = { ...image, assetId: 'new-asset', originalName: 'new.png' }
  const prepared = await prepareChatTurnContext(['image:asset1', 'image:asset1'], [upload], history, null)
  assert.deepEqual(prepared.submittedImages.map(item => item.assetId), ['new-asset', 'asset1'])
  assert.match(prepared.mentionContext, /imageTag="image-3"/)
  const fullTurn = Array.from({ length: MAX_TURN_IMAGES }, (_, index) => ({ ...upload, assetId: `new-${index}` }))
  await assert.rejects(prepareChatTurnContext(['image:asset1'], fullTurn, history, null), /图片总数/)
  assert.equal((await prepareChatTurnContext([], fullTurn, [], null)).submittedImages.length, MAX_TURN_IMAGES)
  assert.deepEqual(await prepareChatTurnContext(['image:missing'], [upload], [], null, 'saved context'), { mentionContext: 'saved context', submittedImages: [upload] })
  const resolver = createMentionResolver(null, [image])
  const result = await resolveMentionsToContext([...paths, 'image:asset1'], resolver)
  assert.equal(result.context, '', 'resource mentions must never expand manuscript, sketch or chain bodies')
  assert.deepEqual(result.images.map(item => item.assetId), ['asset1'])
  assert.deepEqual(await resolver.resolve('/fiction/missing.md'), { type: 'passthrough' })
  assert.equal((await resolver.resolve('image:参考 图.png')).image.assetId, 'asset1')
  await assert.rejects(() => resolver.resolve('image:missing'), /不存在/)
  await assert.rejects(() => resolver.resolve('selectedText'), /没有选中/)

  const { selectedTextLines } = require('../src/shared/selected-text.ts')
  const source = '一行\r\n二😀行\r\n三行\r\n'
  assert.deepEqual(selectedTextLines(source, 4, 10), { offset: 2, limit: 1 }, 'end at next line start must exclude that line')
  assert.deepEqual(selectedTextLines(source, 5, 13), { offset: 2, limit: 2 })
  const selection = { sourcePath: '/fiction/第一章.md', text: '<片段> & @selectedText', startOffset: 4, endOffset: 10, offset: 2, limit: 1, sequence: 1 }
  await assert.rejects(createMentionResolver({ ...selection, sourcePath: '' }, []).resolve('selectedText'), /来源路径/)
  const selectedResolver = createMentionResolver(selection, [])
  const pendingSnapshot = prepareChatTurnContext(['selectedText'], [], [], selection)
  selection.text = '发送后编辑'
  selection.offset = 99
  selection.sourcePath = '/fiction/下一章.md'
  assert.match((await pendingSnapshot).mentionContext, /path="\/fiction\/第一章\.md" offset="2" limit="1">\n&lt;片段&gt;/, 'in-flight submission must retain its source path, range and text')
  const snapshot = await resolveMentionsToContext(['selectedText'], selectedResolver)
  assert.equal(snapshot.context, '<SelectedText path="/fiction/第一章.md" offset="2" limit="1">\n&lt;片段&gt; &amp; @selectedText\n</SelectedText>')
  const { prepareUserTurn, createEmptySession, buildUserAiContent } = require('../src/renderer/src/features/chat/chat-state.ts')
  const raw = '对照 @/fiction/第一章.md，再看 @/fiction/第一章.md，改写 @selectedText'
  const first = prepareUserTurn({ session: createEmptySession(), text: raw, images: [], context: snapshot.context }).session
  const message = first.messages[0]
  assert.equal(message.content, raw.replace('@selectedText', snapshot.context))
  selection.text = '再次编辑正文'
  assert.equal(buildUserAiContent(message), raw.replace('@selectedText', snapshot.context), 'submitted message must not follow later manuscript edits')
  assert.equal(message.resolvedContext, undefined)
  assert.equal(buildUserAiContent(message), message.content, 'embedded token in selection must never be recursively replaced')
  const second = prepareUserTurn({ session: first, text: '参考 @/fiction/第一章.md', images: [], context: '' }).session
  assert.equal(second.messages[0].content, message.content, 'new turns must not reinterpret historical selections')
  assert.equal(buildUserAiContent(second.messages[1]), '参考 @/fiction/第一章.md')
  const retry = prepareUserTurn({ session: createEmptySession(), text: message.content, images: [], context: '' }).session
  assert.equal(buildUserAiContent(retry.messages[0]), message.content)
  const quoted = prepareUserTurn({ session: createEmptySession(), text: '@"selectedText" 与 @selectedTextExtra', images: [], context: snapshot.context }).session
  assert.equal(quoted.messages[0].content, snapshot.context + ' 与 @selectedTextExtra')
  console.log('Verified path-only mentions without resource reads, selection line coordinates, one-turn substitution, retries and image deduplication.')
})().catch(error => { console.error(error); process.exitCode = 1 })
