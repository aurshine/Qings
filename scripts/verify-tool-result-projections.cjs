const assert = require('node:assert/strict')
require('./register-typescript.cjs')
const { projectToolResult, toolSuccess, toolFailure } = require('../src/main/llm/tools/common/tool-result.ts')
const { toolDisplayDetails } = require('../src/shared/tool-display.ts')

const body = '原文 <正文>\r\n' + '长篇正文'.repeat(100)
const path = '/fiction/甲&乙.md'
const page = { offset: 1, limit: 2, total: 9, reached_end: false }
const input = { items: [
  { path, kind: 'file', pagination: page, text: body, diagnostics: [{ path, message: '格式提醒' }] },
  { path: '/skill', kind: 'directory', pagination: null, text: '---\nchildren: []\n---\n' },
  { path: '/fiction/missing.md', request_index: 2, code: 'NOT_FOUND', error: '资源未声明' },
] }
const read = projectToolResult(toolSuccess('read', 'r1', input))
assert.match(read.content[0].text, /^<qings_read succeeded="2" failed="1">/)
assert(read.content[0].text.includes('<resource path="/fiction/甲&amp;乙.md" offset="1" limit="2" total="9" reached_end="false">\n' + body + '\n</resource>'))
assert.match(read.content[0].text, /<diagnostic path=.+>格式提醒<\/diagnostic>/)
assert.match(read.content[0].text, /<resource path="\/skill">\n---/)
assert.match(read.content[0].text, /<error path="\/fiction\/missing.md" code="NOT_FOUND" argument="requests\[2\]\.path">资源未声明\n建议：[^<]+children/)
assert.equal(read.details.receipt.data.items[0].text, body)
assert.equal(toolDisplayDetails(read.details).items[0].text_preview, body)
assert.deepEqual(toolDisplayDetails(read.details).items[0].pagination, page)
const longRead = projectToolResult(toolSuccess('read', 'r2', {
  items: Array.from({ length: 8 }, () => ({ path, text: '甲'.repeat(12_000), pagination: page })),
}))
assert.equal(longRead.details.display.items[0].text_preview.length, 8000)
assert.equal(longRead.details.display.items.reduce((sum, item) => sum + item.text_preview.length, 0), 48000)
assert.equal(longRead.details.display.items[7].text_preview_truncated, true)

const search = projectToolResult(toolSuccess('search', 's1', {
  path: '/', query: 'secret-query', pagination: page, hits: [
    { path, line: 2, text: '保留 <文本>' },
    { path, line: 9, text: '命中' },
  ], errors: [{ path: '/memory', code: 'IO_ERROR', message: '无法读取' }],
}))
assert.match(search.content[0].text, /^<qings_search offset="1" limit="2" total="9" reached_end="false">/)
assert.equal((search.content[0].text.match(/<resource /g) ?? []).length, 1)
assert.match(search.content[0].text, /<hit line="2">保留 <文本><\/hit>/)
assert.doesNotMatch(search.content[0].text, /secret-query/)
assert.match(search.content[0].text, /<error path="\/memory" code="IO_ERROR">无法读取\n建议：/)
const lateMatch = projectToolResult(toolSuccess('search', 's2', {
  hits: [{ path, line: 3, text: '前'.repeat(600) + '雾角' + '后'.repeat(600), match: { start: 600, length: 2 } }],
})).details.display.hits[0]
assert.equal(lateMatch.text.slice(lateMatch.match.start, lateMatch.match.start + lateMatch.match.length), '雾角')
assert.equal(lateMatch.text_preview_truncated, true)
for (const name of ['edit', 'write', 'move']) {
  assert.equal(projectToolResult(toolSuccess(name, name, { path })).content[0].text, '<qings_' + name + '>\n操作成功。\n</qings_' + name + '>')
}
const failure = projectToolResult(toolFailure('edit', 'e1', '匹配不唯一'), undefined, { code: 'MATCH_AMBIGUOUS' })
assert.match(failure.content[0].text, /<error code="MATCH_AMBIGUOUS">匹配不唯一<\/error>/)
assert.equal(failure.details.receipt.ok, false)
console.log('Verified complete native receipts, compact display, resource tags, diagnostics, global search pagination and structured failures.')
