const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Worker } = require('node:worker_threads')
require('./register-typescript.cjs')
const { isWithinMount } = require('../src/main/project/vfs/index.ts')
const { Resource } = require('../src/main/project/vfs/resource.ts')
const { changeResources, configureProjectVfs, getProjectVfs, releaseProjectVfs, updateBundledSkills } = require('../src/main/project/project-vfs.ts')
const { readManuscript, refreshManuscript, saveManuscript, searchManuscripts } = require('../src/main/project/manuscript-service.ts')
const { createTreeEntry, moveTreeEntry, projectTree, renameTreeEntry, reorderFiles } = require('../src/main/project/file-tree-service.ts')
const { readMemoryForPrompt } = require('../src/main/project/memory-service.ts')
const { openMemoryLearning } = require('../src/main/project/memory-learning.ts')
const { setVfsSkillEnabled, listVfsSkills } = require('../src/main/project/skill-service.ts')
const { beginTurnChanges, clearTurnChanges, getTurnChangeSummary, readTurnChangeFile } = require('../src/main/project/turn-change-store.ts')
const { revertTurnChanges } = require('../src/main/project/revert-turn-changes.ts')
const { saveDocumentDraft } = require('../src/main/project/editor-draft-store.ts')
const { ProjectSkillResources } = require('../src/main/llm/registry/skill-registry.ts')
const { initializeRuntimeConfiguration } = require('../src/main/llm/runtime/runtime-config.ts')
const { initializeToolRegistryConfiguration, createProjectTools } = require('../src/main/llm/registry/tool-registry.ts')
const { createReadTool } = require('../src/main/llm/tools/read.ts')
const { searchProject } = require('../src/main/project/search/project-search-service.ts')
const { getProjectWritingStatistics, releaseWritingStatistics } = require('../src/main/project/vfs-statistics.ts')
const { commitProjectPlan, initializeProjectCommits } = require('../src/main/project/project-commit.ts')
const { executeTool } = require('./resource-tool-fixture.cjs')

const temp = fs.realpathSync(os.tmpdir())
const sandbox = fs.mkdtempSync(path.join(temp, 'qings-vfs-'))
const folder = name => { const root = path.join(sandbox, name); fs.mkdirSync(root); return root }
const reject = (fn, code) => assert.rejects(fn, error => error.code === code)
const raw = (project, file) => fs.readFileSync(path.join(project, file), 'utf8')
const exists = (project, file) => fs.existsSync(path.join(project, file))

function verifyMountPaths() {
  assert.equal(isWithinMount('/unregistered/child/note.md', '/unregistered/child'), true)
  assert.equal(isWithinMount('/unregistered/child', '/unregistered/child'), true)
  assert.equal(isWithinMount('/unregistered/child2/note.md', '/unregistered/child'), false)
  assert.equal(isWithinMount('/unregistered', '/unregistered/child'), false)
  assert.equal(isWithinMount('/skill', '/'), true)
  assert.equal(isWithinMount('/', '/skill'), false)
  assert.equal(isWithinMount('/', '/'), true)
  assert.throws(() => isWithinMount('/skill/../chapter.md', '/'), { code: 'INVALID_PATH' })
  assert.throws(() => isWithinMount('/skill', 'skill'), { code: 'INVALID_PATH' })
}

async function verifyCore() {
  const root = folder('core')
  const pool = await getProjectVfs(root)
  const directory = '/fiction/nested'
  const source = directory + '/source.md'
  const copy = directory + '/new.md'
  const renamed = directory + '/renamed.md'
  assert.equal((await createTreeEntry(root, '/fiction', 'nested', 'directory')).value.success, true)
  assert.equal((await createTreeEntry(root, directory, 'source.md', 'file')).value.success, true)
  assert(!exists(root, 'vfs/fiction/nested/source.md'), 'Declaring a file must not physically create it')
  assert.equal(await pool.exist('/fiction/nested2'), false)
  const bomHeader = '\uFEFF---\r\n# retained\r\na: x\r\n---\r\n'
  await changeResources(root, [source], tx => tx.edit(source, bomHeader + 'first\rsecond\n\n'))
  const page = await pool.read(source, 2, 1)
  assert.equal(page.text, bomHeader + 'second\n')
  assert.equal(page.pagination.total, 3)
  assert.equal((await pool.read(source, 10)).text, bomHeader)
  assert.equal((await pool.read(directory, 99, 1)).pagination, null)
  await changeResources(root, [source], tx => tx.content(source, 'first\nfirst'))
  assert.equal(raw(root, 'vfs/fiction/nested/source.md'), bomHeader + 'first\nfirst')
  await reject(() => changeResources(root, [source], tx => tx.patch(source, 'first', 'x')), 'MATCH_AMBIGUOUS')
  await reject(() => changeResources(root, [source], tx => tx.patch(source, 'absent', 'x')), 'MATCH_NOT_FOUND')
  await changeResources(root, [source], tx => tx.attribute(source, 'a.b', { x: [1, null] }))
  assert.deepEqual((await pool.query(source, tx => tx.snapshot(source))).attributes['a.b'], { x: [1, null] })
  const sample = { nested: ['true', '含"引号"与\\反斜杠\n换行', ''], count: 3, active: true, empty: null }
  await changeResources(root, [source], tx => tx.attribute(source, 'sample', sample))
  const quoted = new Resource(raw(root, 'vfs/fiction/nested/source.md'))
  assert.match(quoted.attribution, /^\uFEFF---\r\n# retained\r\na: "x"\r\n/)
  assert.match(quoted.attribution, /- "true"\r\n/)
  assert.match(quoted.attribution, /- "含\\"引号\\"与\\\\反斜杠\\n换行"\r\n/)
  assert.match(quoted.attribution, /- ""\r\n/)
  assert.match(quoted.attribution, /count: 3\r\n.*active: true\r\n.*empty: null\r\n/)
  assert.deepEqual(quoted.properties().attributes.sample, sample)
  assert.equal(quoted.content, 'first\nfirst')
  await reject(() => changeResources(root, [source], tx => tx.attribute(source, 'bad', NaN)), 'INVALID_FORMAT')
  assert.equal(new Resource('---\nnull\n---\nx').withAttribute('a', true, '/x'), '---\na: true\n---\nx')
  assert.equal(new Resource('\n---\nname: sample\n---\n正文').attributionLength, 0)
  const invalid = new Resource('---\na: 1\na: 2\n---\ntext')
  assert.equal(invalid.attributionLength, 0)
  assert(invalid.properties().error)
  const before = raw(root, 'vfs/fiction/nested/source.md')
  await reject(() => pool.transaction(source, tx => tx.move(source, copy), {
    async commit() { throw new Error('Injected save failure') },
  }), 'IO_ERROR')
  assert.equal(await pool.exist(copy), false)
  assert.equal((await pool.read(source)).text, before)
  assert.equal(raw(root, 'vfs/fiction/nested/source.md'), before)
  assert(!exists(root, 'vfs/fiction/nested/new.md'), 'A failed move must not create its target during preparation')
  await changeResources(root, [source], tx => tx.move(source, copy))
  assert.equal(await pool.exist(source), false)
  assert.equal(raw(root, 'vfs/fiction/nested/source.md'), before)
  fs.writeFileSync(path.join(root, 'vfs/fiction/nested/source.md'), 'undeclared old draft')
  await changeResources(root, [copy], tx => tx.move(copy, source))
  assert.equal(raw(root, 'vfs/fiction/nested/source.md'), before)
  fs.writeFileSync(path.join(root, 'vfs/fiction/nested/new.md'), 'undeclared old copy')
  await changeResources(root, [source], tx => tx.copy(source, copy))
  assert.equal(raw(root, 'vfs/fiction/nested/new.md'), before)
  await reject(() => changeResources(root, [source], tx => tx.move(source, copy)), 'CONFLICT')
  assert.equal((await pool.read(source)).text, before)
  await changeResources(root, [source], tx => tx.move(source, renamed))
  assert.equal(raw(root, 'vfs/fiction/nested/renamed.md'), before)
  const saved = await readManuscript(root, renamed)
  assert.deepEqual(await refreshManuscript(root, renamed, saved.digest), { status: 'unchanged' })
  assert.deepEqual((await pool.listDirectory(directory)).map(item => item.name), ['renamed.md', 'new.md'])

  const disk = path.join(root, 'vfs/fiction/nested/renamed.md')
  const external = 'external revision'
  fs.writeFileSync(disk, bomHeader + external)
  fs.writeFileSync(path.join(root, 'vfs/fiction/nested/unlisted.md'), external)
  assert.equal((await pool.read(renamed)).text, bomHeader + external)
  const refreshed = await refreshManuscript(root, renamed, saved.digest)
  assert.equal(refreshed.status, 'updated')
  assert.equal(refreshed.content, external)
  await reject(() => saveManuscript(root, renamed, 'stale editor', saved.digest), 'CONFLICT')
  assert.equal(fs.readFileSync(disk, 'utf8'), bomHeader + external)
  assert.deepEqual((await searchManuscripts(root, external)).results.map(item => item.path), [renamed])
  assert.deepEqual(await getProjectWritingStatistics(root, [renamed]), { total: 16, files: { [renamed]: 16 } })
  await saveManuscript(root, renamed, 'rebased editor', refreshed.digest)
  assert.equal(fs.readFileSync(disk, 'utf8'), bomHeader + 'rebased editor')

  const descriptor = path.join(root, 'vfs/fiction/nested/.directory.md')
  const reorder = names => fs.writeFileSync(descriptor, new Resource(fs.readFileSync(descriptor, 'utf8'))
    .withAttribute('children', names.map(name => ({ name, kind: 'file' })), directory))
  reorder(['new.md', 'unlisted.md'])
  assert.deepEqual((await projectTree(root, directory)).map(item => item.name), ['new.md', 'unlisted.md'])
  assert.equal(await pool.exist(renamed), false)
  assert.deepEqual(await refreshManuscript(root, renamed, refreshed.digest), { status: 'missing' })
  assert.equal(fs.readFileSync(disk, 'utf8'), bomHeader + 'rebased editor')
  reorder(['new.md', 'renamed.md', 'unlisted.md'])
  assert.equal((await readManuscript(root, renamed)).content, 'rebased editor')
  assert.equal((await readManuscript(root, directory + '/unlisted.md')).content, external)

  fs.unlinkSync(disk)
  assert.equal((await pool.query(renamed, tx => tx.peek(renamed))).raw, '')
  assert.equal(fs.existsSync(disk), false)
  assert.equal((await pool.read(renamed)).text, '')
  assert.equal(fs.readFileSync(disk, 'utf8'), '')
  const rootDescriptor = path.join(root, 'vfs/.directory.md')
  fs.unlinkSync(rootDescriptor)
  await reject(() => pool.listDirectory('/fiction'), 'INVALID_FORMAT')
  assert.equal(fs.existsSync(rootDescriptor), false, 'A missing root declaration must not be replaced by a blank file')
  await releaseProjectVfs(root)
  await reject(() => pool.read(renamed), 'CONFLICT')
}

async function verifyWorkspaceFolders() {
  const root = folder('workspace-folders')
  for (const area of ['fiction', 'backstage', 'memory']) {
    const base = '/' + area
    for (const [parent, name, kind] of [[base, 'book', 'directory'], [base + '/book', 'chapter', 'directory'], [base + '/book/chapter', 'scene.md', 'file'], [base, 'notes.md', 'file']]) {
      assert.equal((await createTreeEntry(root, parent, name, kind)).value.success, true)
    }
    const address = base + '/book/chapter'
    const initial = await readManuscript(root, address)
    await saveManuscript(root, address, 'Folder text ' + area, initial.digest)
    assert.equal((await readManuscript(root, address)).content, 'Folder text ' + area)
    await reject(() => saveManuscript(root, address, 'stale', initial.digest), 'CONFLICT')
    assert.deepEqual((await projectTree(root, address)).map(entry => entry.name), ['scene.md'])
    if (area === 'memory') {
      const saved = await readManuscript(root, address)
      await reject(() => saveManuscript(root, address, 'a'.repeat(1_000_001), saved.digest), 'INVALID_FORMAT')
      assert.equal((await readManuscript(root, address)).digest, saved.digest)
    }
    const results = await searchManuscripts(root, 'Folder text', area)
    assert.deepEqual(results.results.map(hit => hit.path), [address])
    assert.equal((await reorderFiles(root, base, ['notes.md', 'book'])).value.success, true)
    assert.equal((await moveTreeEntry(root, base + '/notes.md', address)).value.success, true)
    assert.equal((await renameTreeEntry(root, address + '/scene.md', 'opening.md')).value.success, true)
    await releaseProjectVfs(root)
    assert.deepEqual((await projectTree(root, address)).map(entry => entry.name), ['opening.md', 'notes.md'])
  }
  await releaseProjectVfs(root)
}

async function verifyCacheCleanup() {
  const root = folder('cache-cleanup')
  const outside = folder('cache-cleanup-outside')
  const pool = await getProjectVfs(root)
  const volume = '/fiction/volume'
  const kept = volume + '/keep.md'
  const removed = volume + '/removed.md'
  const detached = '/fiction/detached'
  await changeResources(root, [volume, detached], async tx => {
    await tx.declare(volume, 'directory')
    await tx.declare(kept, 'file')
    await tx.edit(kept, 'must survive')
    await tx.declare(removed, 'file')
    await tx.edit(removed, 'removed chapter')
    await tx.declare(detached, 'directory')
    await tx.declare(detached + '/leaf.md', 'file')
    await tx.edit(detached + '/leaf.md', 'detached chapter')
  })
  await changeResources(root, [removed, detached], async tx => {
    await tx.delete(removed)
    await tx.delete(detached)
  })
  fs.writeFileSync(path.join(outside, 'outside.md'), 'outside the project')
  fs.symlinkSync(outside, path.join(root, 'vfs/fiction/detached/link'), 'junction')
  fs.symlinkSync(outside, path.join(root, 'vfs/fiction/link'), 'junction')
  fs.writeFileSync(path.join(root, 'outside-vfs.md'), 'outside the mount')
  fs.writeFileSync(path.join(root, 'vfs/unlisted.txt'), 'unlisted at the mount root')
  const descriptor = 'vfs/fiction/volume/.directory.md'
  const declaration = raw(root, descriptor)
  fs.writeFileSync(path.join(root, descriptor), '---\nchildren: invalid\n---\n')
  await reject(() => pool.clearUndeclaredResources(), 'INVALID_FORMAT')
  assert(exists(root, 'vfs/unlisted.txt'))
  assert(exists(root, 'vfs/fiction/detached/leaf.md'))
  fs.unlinkSync(path.join(root, descriptor))
  await reject(() => pool.clearUndeclaredResources(), 'INVALID_FORMAT')
  assert(exists(root, 'vfs/fiction/volume/keep.md'))
  assert(exists(root, 'vfs/fiction/volume/removed.md'))
  fs.writeFileSync(path.join(root, descriptor), declaration)

  const reattached = volume + '/reattached.md'
  fs.writeFileSync(path.join(root, 'vfs/fiction/volume/reattached.md'), 'queued declaration')
  const declare = pool.transaction(reattached, tx => tx.declare(reattached, 'file'))
  const cleanup = pool.clearUndeclaredResources()
  await declare
  assert.equal(await cleanup, 3)
  assert.equal(raw(root, 'vfs/fiction/volume/keep.md'), 'must survive')
  assert.equal(raw(root, 'vfs/fiction/volume/reattached.md'), 'queued declaration')
  assert(exists(root, descriptor))
  assert(!exists(root, 'vfs/unlisted.txt'))
  assert(!exists(root, 'vfs/fiction/volume/removed.md'))
  assert(!exists(root, 'vfs/fiction/detached'))
  assert(fs.lstatSync(path.join(root, 'vfs/fiction/link')).isSymbolicLink())
  assert.equal(raw(outside, 'outside.md'), 'outside the project')
  assert.equal(raw(root, 'outside-vfs.md'), 'outside the mount')
  assert.equal(await pool.clearUndeclaredResources(), 0)
  await releaseProjectVfs(root)
}

async function verifyWorkersDoNotHoldWrites() {
  const root = folder('search-and-save')
  const first = '/fiction/first.md'
  const second = '/fiction/second.md'
  for (const name of ['first.md', 'second.md']) {
    assert.equal((await createTreeEntry(root, '/fiction', name, 'file')).value.success, true)
    fs.writeFileSync(path.join(root, 'vfs/fiction', name), 'needle')
  }
  async function saveWhilePaused(matches, start, content, checkSaved) {
    const initial = await readManuscript(root, second)
    const post = Worker.prototype.postMessage
    let entered, resume, task, save, timeout
    const paused = new Promise(resolve => { entered = resolve })
    Worker.prototype.postMessage = function (message, ...args) {
      if (!matches(message) || resume) return post.call(this, message, ...args)
      resume = () => post.call(this, message, ...args)
      entered()
    }
    try {
      task = start()
      await Promise.race([paused, task.then(() => { throw new Error('Worker was not reached') })])
      save = saveManuscript(root, second, content, initial.digest)
      await Promise.race([save.then(() => checkSaved?.()), new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Background Worker blocked a manuscript save')), 5000)
      })])
      assert.equal(raw(root, 'vfs/fiction/second.md'), content)
    } finally {
      clearTimeout(timeout)
      Worker.prototype.postMessage = post
      resume?.()
      await Promise.allSettled([task, save])
    }
    return task
  }
  try {
    const search = await saveWhilePaused(message => message?.address === first, () => searchManuscripts(root, 'needle'), 'updated')
    assert.deepEqual(search.results.map(item => item.path), [first, second], 'A search uses the captured committed text')

    const counts = await saveWhilePaused(message => message === 'needle', () => {
      const task = getProjectWritingStatistics(root)
      assert.equal(getProjectWritingStatistics(root), task, 'Concurrent requests share the pending snapshot')
      return task
    }, 'revised-text', async () => {
      assert.deepEqual(await getProjectWritingStatistics(root), { total: 18, files: { [first]: 6, [second]: 12 } })
    })
    assert.deepEqual(counts, { total: 13, files: { [first]: 6, [second]: 7 } }, 'Statistics use the captured committed text')

    assert.equal((await createTreeEntry(root, '/fiction', 'unreadable.md', 'file')).value.success, true)
    fs.writeFileSync(path.join(root, 'vfs/fiction/unreadable.md'), Buffer.from([0xff]))
    assert.deepEqual(await getProjectWritingStatistics(root, [second]), { total: 12, files: { [second]: 12 } })
  } finally {
    await releaseWritingStatistics(root)
    await releaseProjectVfs(root)
  }
}

async function verifyMemoryLearning() {
  const root = folder('memory-learning')
  const brief = '/memory/memory.md'
  const topic = '/memory/人物.md'
  const nested = '/memory/old/关系.md'
  const header = '---\r\ncustom: yes\r\n---\r\n'
  const body = '# 人物\r\n- 旧偏好\r\n- 保留\r\n- 保留'
  const controller = new AbortController()
  const open = () => openMemoryLearning(root, controller.signal)
  const update = (path, before, after) => ({ path, before, after, evidence: '我比较喜欢让人物自己作选择' })
  const append = update(topic, '', '- 选择')
  await readMemoryForPrompt(root)
  await changeResources(root, [brief], async tx => {
    await tx.edit(brief, header + body)
    await tx.declare('/memory/old', 'directory')
    await tx.declare(nested, 'file')
    await tx.content(nested, '- 旧主题')
  })
  const first = await open()
  assert.equal(first.brief, body)
  assert.deepEqual(first.topics, [nested])
  await reject(() => first.read('/fiction/story.md'), 'INVALID_PATH')
  await reject(() => first.commit([update('/fiction/story.md', '', '写入')]), 'INVALID_PATH')
  await reject(() => first.commit([update(nested, '', '未读')]), 'INVALID_PATH')
  await reject(() => first.commit([update(brief, '- 保留', '重复行')]), 'MATCH_AMBIGUOUS')
  await reject(() => first.commit([update(brief, '旧偏好', '非完整行')]), 'MATCH_NOT_FOUND')
  await reject(() => first.commit([update(brief, '# 人物', '覆盖标题')]), 'INVALID_FORMAT')
  await reject(() => first.commit([update(brief, '- 旧偏好', '')]), 'INVALID_FORMAT')
  await reject(() => first.commit([update(brief, '', '多\n行')]), 'INVALID_FORMAT')
  assert.equal(await first.read(nested), '- 旧主题')
  const change = await first.commit([update(brief, '- 旧偏好', '- 新偏好'), append, append, update(nested, '', '- 增补')])
  assert.deepEqual(change.resourceIds, [brief, topic, nested])
  assert.equal(raw(root, 'vfs/memory/memory.md'), header + body.replace('旧偏好', '新偏好'))
  assert.equal(raw(root, 'vfs/memory/人物.md'), '- 选择\n')
  assert.equal(raw(root, 'vfs/memory/old/关系.md'), '- 旧主题\n- 增补\n')
  const second = await open()
  await second.read(topic)
  assert.equal(await second.commit([append]), undefined)
  const revise = update(topic, '- 选择', '- 修改')
  const detached = '/memory/隐藏.md'
  fs.writeFileSync(path.join(root, 'vfs/memory/隐藏.md'), '未声明的作者原稿')
  await reject(() => second.commit([revise, update(detached, '', '覆盖')]), 'CONFLICT')
  assert.equal(raw(root, 'vfs/memory/隐藏.md'), '未声明的作者原稿')
  saveDocumentDraft(root, topic, { content: '草稿', baseline: '- 选择\n', digest: 'draft', editRevision: 1 })
  await reject(() => second.commit([update('/memory/新建.md', '', '新建'), revise]), 'CONFLICT')
  assert(!exists(root, 'vfs/memory/新建.md'))
  saveDocumentDraft(root, topic, null)
  await changeResources(root, [brief], tx => tx.content(brief, '作者修改了简报'))
  await reject(() => second.commit([revise]), 'CONFLICT')
  const third = await open()
  await third.read(topic)
  controller.abort()
  await assert.rejects(third.commit([revise]), { name: 'AbortError' })
  assert.equal(raw(root, 'vfs/memory/人物.md'), '- 选择\n')
  await releaseProjectVfs(root)
}

async function verifyProject() {
  const root = folder('project')
  const second = folder('other')
  fs.writeFileSync(path.join(root, 'unlisted.md'), 'needle unlisted')
  fs.writeFileSync(path.join(root, 'chapter.md'), 'unmanaged original')
  const pool = await getProjectVfs(root)
  assert(fs.existsSync(path.join(root, 'vfs/.directory.md')))
  assert(!fs.existsSync(path.join(root, '.Qings')))
  assert.equal(await pool.exist('/fiction/unlisted.md'), false)
  assert.equal(await getProjectVfs(root), pool)
  assert.notEqual(await getProjectVfs(second), pool)
  assert.deepEqual((await listVfsSkills(root)).skills.filter(item => item.valid).map(item => item.name).sort(),
    ['custom-skill-creator', 'fiction-style-analysis', 'media-design', 'media-translator'])
  const notifications = []
  const context = { rootPath: root, resourceAccess: { workspace: 'write', skills: 'write', plot: 'write' }, memoryAccess: 'write', sendResourceChanged: value => notifications.push(value) }
  const tools = new Map(createProjectTools(context).map(tool => [tool.name, tool]))
  assert.deepEqual([...tools.keys()].sort(), ['edit', 'move', 'read', 'search', 'write'])
  const call = (name, args) => tools.get(name).execute('sample', args)
  const chapter = '/fiction/chapter.md'
  const directoryBody = '# 卷目录\n\n本卷的结构概览。'
  const directoryRaw = '---\nchildren:\n  - {name: chapter.md, kind: file}\n---\n' + directoryBody
  await call('write', { path: '/fiction', mode: 'overwrite', content: directoryRaw })
  const directoryRead = (await createReadTool(context).execute('read', { requests: [{ path: '/fiction', offset: 2, limit: 1 }] })).details.items[0]
  assert.equal(directoryRead.text, directoryRaw)
  assert.equal(directoryRead.pagination, null)
  const slashRead = await call('read', { requests: [
    { path: '/fiction/', offset: 2, limit: 1 },
    { path: `${chapter}/` },
    { path: '/fiction//chapter.md' },
    { path: '/fiction//' },
    { path: '//' },
  ] })
  const slashReads = slashRead.details.receipt.data.items
  assert.deepEqual(slashReads[0], directoryRead)
  assert.equal(slashReads[1].code, 'INVALID_PATH')
  assert.match(slashReads[1].error, /预期为目录/)
  assert.match(slashRead.content[0].text, /<resource path="\/fiction">/)
  for (const item of slashReads.slice(2)) {
    assert.equal(item.code, 'INVALID_PATH')
    assert.equal(item.error, '虚拟路径包含非法名称')
  }
  assert(!exists(root, 'vfs/fiction/chapter.md'))
  const header = '---\n# keep\nrelated: /backstage/主线\nmarker: header-only\n---\n'
  await call('write', { path: chapter, mode: 'overwrite', content: header + 'one\r\nneedle' })
  assert.equal(raw(root, 'chapter.md'), 'unmanaged original')
  const callForModel = async (name, args) => (await executeTool(tools.get(name), args)).content[0].text
  assert.match(await callForModel('edit', { path: chapter, old_text: 'absent', new_text: 'x' }),
    /MATCH_NOT_FOUND[\s\S]*当前原文中找不到 old_text[\s\S]*建议：用 read/)
  assert.match(await callForModel('write', { path: '/fiction/absent.md', mode: 'append', content: 'x' }),
    /NOT_FOUND[\s\S]*涉及资源：\/fiction\/absent\.md[\s\S]*建议：[^<]*children/)
  assert.match(await callForModel('move', { from: chapter, to: '/fiction/absent/chapter.md' }),
    /NOT_FOUND[\s\S]*to 的父目录尚未声明[\s\S]*涉及资源：\/fiction\/absent\n建议：/)
  assert.match(await callForModel('search', { path: chapter, query: '(' }),
    /INVALID_FORMAT[\s\S]*query 的正则表达式无效（Unterminated group）[\s\S]*建议：/)
  const failedRead = await callForModel('read', { requests: [{ path: 'relative.md' }, { path: '/fiction/absent.md' }] })
  assert.match(failedRead, /^<qings_read succeeded="0" failed="2">/)
  assert.match(failedRead, /INVALID_PATH" argument="requests\[0\]\.path">需要绝对虚拟路径\n建议：/)
  assert.match(failedRead, /NOT_FOUND" argument="requests\[1\]\.path">资源未声明\n建议：/)
  assert.equal(await pool.exist(chapter), true)
  assert.equal(notifications.length, 2)
  assert.equal(notifications.at(-1).resourceId, chapter)
  const initial = await readManuscript(root, chapter)
  assert.equal(initial.content, 'one\r\nneedle')
  assert.equal(Object.hasOwn(initial, 'related'), false)
  await saveManuscript(root, chapter, 'one\r\nneedle text', initial.digest)
  assert.equal(raw(root, 'vfs/fiction/chapter.md'), header + 'one\r\nneedle text')
  await reject(() => saveManuscript(root, chapter, 'stale', initial.digest), 'CONFLICT')
  await Promise.all(['A', 'B', 'C'].map(content => call('write', { path: chapter, mode: 'append', content })))
  assert.match((await readManuscript(root, chapter)).content, /ABC$/)
  assert.deepEqual(await projectTree(root, '/fiction'), [{ path: chapter, parentPath: '/fiction', name: 'chapter.md', isDirectory: false }])
  assert.deepEqual(await getProjectWritingStatistics(root), { total: 16, files: { [chapter]: 16 } })
  assert.deepEqual(await getProjectWritingStatistics(root, [chapter]), { total: 16, files: { [chapter]: 16 } })
  assert.equal(await (await getProjectVfs(second)).exist(chapter), false)
  const planPath = '/backstage/企划.md'
  await createTreeEntry(root, '/backstage', '企划.md', 'file')
  await saveManuscript(root, planPath, 'needle plan', (await readManuscript(root, planPath)).digest)
  const skillPath = '/skill/example/SKILL.md'
  await changeResources(root, ['/skill'], async tx => {
    await tx.declare('/skill/example', 'directory')
    await tx.declare(skillPath, 'file')
  })
  assert(!exists(root, 'vfs/skill/example/SKILL.md'))
  assert(!(await ProjectSkillResources.load(root)).getSessionSkills().some(item => item.name === 'example'))
  await changeResources(root, [skillPath], tx => tx.edit(skillPath, '---\nname: example\ndescription: useful\nmetadata:\n  qings-enabled: 0\nlicense: [one, two]\n---\nneedle skill'))
  assert.equal((await ProjectSkillResources.load(root)).getSessionSkills().find(item => item.name === 'example').disableModelInvocation, false)
  await setVfsSkillEnabled(root, 'example', false)
  const skill = await ProjectSkillResources.load(root)
  assert(!require('../node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js').formatSkillsForPrompt(skill.getSessionSkills()).includes('<name>example</name>'))
  assert.match(await skill.expandSkillCommand('/skill:example'), /needle skill/)
  await call('move', { from: '/skill/example', to: '/skill/renamed' })
  assert.equal(await pool.exist(skillPath), false)
  assert.match((await pool.read('/skill/renamed/SKILL.md')).text, /needle skill/)
  const nestedSkill = '/skill/renamed/reference/SKILL.md'
  await changeResources(root, [nestedSkill], async tx => {
    await tx.declare('/skill/renamed/reference', 'directory')
    await tx.declare(nestedSkill, 'file')
    await tx.edit(nestedSkill, '---\nname: keep-name\n---\nreference text')
  })
  await call('move', { from: '/skill/renamed/reference', to: '/skill/renamed/reference2' })
  assert.match((await pool.read('/skill/renamed/reference2/SKILL.md')).text, /name: keep-name/)
  assert.equal((await ProjectSkillResources.load(root)).getSessionSkills().find(item => item.name === 'renamed').disableModelInvocation, true)
  const bundledPath = '/skill/media-design/SKILL.md'
  await setVfsSkillEnabled(root, 'media-design', true)
  await releaseProjectVfs(root)
  const reopened = await getProjectVfs(root)
  assert.equal((await reopened.read('/fiction')).text, directoryRaw)
  assert.equal((await ProjectSkillResources.load(root)).getSessionSkills().find(item => item.name === 'media-design').disableModelInvocation, false)
  await updateBundledSkills(root)
  assert.equal((await ProjectSkillResources.load(root)).getSessionSkills().find(item => item.name === 'media-design').disableModelInvocation, true)
  assert.match((await reopened.read(bundledPath, 1, -1)).text, /name: "media-design"/)
  assert(await reopened.exist('/skill/renamed/SKILL.md'))
  const memory = '/memory/memory.md'
  const firstRead = await createReadTool(context).execute('missing', { requests: [{ path: memory }] })
  assert.equal(firstRead.details.items[0].code, 'NOT_FOUND')
  assert.equal((await readMemoryForPrompt(root)).value, '')
  await call('write', { path: memory, mode: 'overwrite', content: 'needle memory' })
  const memoryBody = '---\r\ncustom: { tags: [one, two] }\r\n---\r\nneedle memory'
  await saveManuscript(root, memory, memoryBody, (await readManuscript(root, memory)).digest)
  assert.equal((await readManuscript(root, memory)).content, memoryBody)
  assert.equal((await reopened.query(memory, tx => tx.snapshot(memory))).attributes.custom, undefined)
  assert.equal(new Resource(raw(root, 'vfs/memory/memory.md')).content, memoryBody)
  await call('write', { path: memory, mode: 'overwrite', content: memoryBody })
  const rawMemory = await reopened.query(memory, tx => tx.snapshot(memory))
  assert.deepEqual(rawMemory.attributes.custom, { tags: ['one', 'two'] })
  assert.equal(rawMemory.content, 'needle memory')
  const headerAtEof = memoryBody.slice(0, -'\r\nneedle memory'.length)
  await call('write', { path: memory, mode: 'overwrite', content: headerAtEof })
  await saveManuscript(root, memory, 'needle memory', (await readManuscript(root, memory)).digest)
  assert.equal((await reopened.query(memory, tx => tx.snapshot(memory))).raw, memoryBody)
  await changeResources(root, ['/memory'], async tx => {
    await tx.declare('/memory/sub', 'directory')
    await tx.edit('/memory/sub', directoryBody)
    await tx.declare('/memory/sub/fact.md', 'file')
    await tx.edit('/memory/sub/fact.md', 'nested')
  })
  assert.equal((await reopened.query('/memory/sub', tx => tx.snapshot('/memory/sub'))).content, directoryBody)
  const topics = await projectTree(root, '/memory')
  assert.deepEqual(topics.map(item => item.path), [memory, '/memory/sub'])
  assert.equal(topics[1].children[0].path, '/memory/sub/fact.md')
  await call('move', { from: memory, to: '/memory/backup.md' })
  assert.equal(await reopened.exist(memory), false)
  assert.equal((await readMemoryForPrompt(root)).value, memoryBody)
  const result = await searchProject(root, { partitions: ['fiction', 'memory', 'skill', 'backstage'] }, { path: '/', query: 'needle', limit: -1 })
  assert.deepEqual(new Set(result.hits.map(item => item.path)), new Set([chapter, planPath, '/skill/renamed/SKILL.md', memory, '/memory/backup.md']))
  assert.equal(result.hits.find(item => item.path === chapter).line, 2)
  assert.equal((await searchProject(root, { partitions: ['fiction'] }, { path: chapter, query: 'header-only' })).pagination.total, 0)

  const directory = '/memory/sub'
  const directoryHit = { path: directory, line: 3, text: '本卷的结构概览。', match: { start: 0, length: 2 } }
  const directSearch = await call('search', { path: directory, query: '本卷' })
  assert.deepEqual(directSearch.details.receipt.data.hits, [directoryHit])
  assert.match(directSearch.content[0].text, /<resource path="\/memory\/sub">\n<hit line="3">本卷的结构概览。<\/hit>/)
  // Anchor the fixture heading so unrelated mentions in bundled Skills do not change pagination.
  const query = '^本卷|needle text'
  const recursivePage = (await call('search', { path: '/', query, offset: 3, limit: 1 })).details.receipt.data
  assert.deepEqual(recursivePage.hits, [directoryHit])
  assert.deepEqual(recursivePage.pagination, { total: 3, offset: 3, limit: 1, reached_end: true })
  assert.deepEqual((await call('search', { path: directory, query: 'fact\\.md' })).details.receipt.data.hits, [])
  const fictionSearch = (await call('search', { path: '/fiction', query })).details.receipt.data
  const slashSearch = await call('search', { path: '/fiction/', query })
  assert.equal(slashSearch.details.receipt.data.path, '/fiction')
  assert.deepEqual(slashSearch.details.receipt.data, fictionSearch)
  assert.deepEqual(fictionSearch.hits.map(hit => hit.path), ['/fiction', chapter])
  assert.match(slashSearch.content[0].text, /<resource path="\/fiction">/)
  assert.match(await callForModel('search', { path: `${chapter}/`, query }), /INVALID_PATH[\s\S]*目标是文件，预期为目录/)
  for (const path of ['/fiction//chapter.md', '/fiction//', '//']) {
    assert.match(await callForModel('search', { path, query }), /INVALID_PATH[\s\S]*虚拟路径包含非法名称/)
  }

  const restrictedSearch = { partitions: ['fiction'], fictionPaths: [chapter] }
  assert.deepEqual((await searchProject(root, restrictedSearch, { path: '/', query: '本卷' })).hits, [{ ...directoryHit, path: '/fiction' }])
  await reject(() => searchProject(root, restrictedSearch, { path: directory, query: '本卷' }), 'UNSUPPORTED')
  assert.deepEqual((await searchManuscripts(root, '本卷', 'fiction')).results, [])

  await changeResources(root, ['/'], tx => tx.content('/', '项目根目录概览'))
  const rootHits = (await call('search', { path: '/', query: '^项目根目录概览$' })).details.receipt.data.hits
  assert.deepEqual(rootHits.map(({ path, line }) => [path, line]), [['/', 1]])
  await reject(() => searchProject(root, { partitions: [] }, { path: '/', query: '项目根目录概览' }), 'UNSUPPORTED')

  const restrictedContext = { rootPath: root, resourceAccess: { workspace: 'read' }, workspaceReadPaths: [chapter] }
  const [scopedSearch] = createProjectTools(restrictedContext, ['search'])
  const scopedResult = await scopedSearch.execute('search', { path: '/fiction/', query })
  assert.deepEqual(scopedResult.details.receipt.data, fictionSearch)
  await assert.rejects(() => scopedSearch.execute('search', { path: '/fiction/unlisted.md/', query }), /\[UNSUPPORTED\]/)
  const restricted = createReadTool(restrictedContext)
  const reads = (await restricted.execute('read', { requests: [
    { path: '/' }, { path: chapter, offset: 2 }, { path: '/memory/' }, { path: '/fiction/' }, { path: `${chapter}/` },
  ] })).details.items
  assert.deepEqual(new Resource(reads[0].text).properties().attributes.children, [{ name: 'fiction', kind: 'directory' }])
  assert.equal(reads[1].pagination.offset, 2)
  assert.equal(reads[2].code, 'UNSUPPORTED')
  assert.equal(reads[3].path, '/fiction')
  assert.deepEqual(new Resource(reads[3].text).properties().attributes.children, [{ name: 'chapter.md', kind: 'file' }])
  assert.equal(reads[4].code, 'INVALID_PATH')
  assert.match(reads[4].error, /预期为目录/)
  const turn = beginTurnChanges(root, 'turn1')
  const secondTurn = beginTurnChanges(root, 'turn2')
  assert.throws(() => clearTurnChanges(root), /运行中的 AI 任务/)
  const agentTools = createProjectTools({ ...context, onFilesCommitted: turn.record })
  const apply = (name, args) => agentTools.find(tool => tool.name === name).execute(name, args)
  const moved = '/fiction/renamed.md'
  const projection = beginTurnChanges(root, 'body-projection')
  projection.record([{ path: chapter, before: '---\ntitle: original\n---\n原稿', after: '' }])
  projection.finish('completed')
  assert.deepEqual(readTurnChangeFile(root, 'body-projection', chapter, 'content'), { path: chapter, before: '原稿', after: '' })
  const original = (await reopened.query(chapter, tx => tx.snapshot(chapter))).raw
  await apply('move', { from: chapter, to: moved })
  await apply('edit', { path: moved, old_text: 'needle textABC', new_text: 'intermediate' })
  await apply('edit', { path: moved, old_text: 'intermediate', new_text: 'new text' })
  const movedRaw = (await reopened.query(moved, tx => tx.snapshot(moved))).raw
  await changeResources(root, [moved], tx => tx.edit(moved, 'second turn'), { onFilesCommitted: secondTurn.record })
  await changeResources(root, [moved], tx => tx.edit(moved, 'manual edit after both turns'))
  assert.equal(getTurnChangeSummary(root, 'turn1'), null)
  secondTurn.finish('stopped')
  turn.finish('completed')
  assert.deepEqual(getTurnChangeSummary(root, 'turn1').files, [
    { path: '/fiction/.directory.md', displayPath: '/fiction', kind: 'modified' },
    { path: chapter, displayPath: chapter, kind: 'deleted' },
    { path: moved, displayPath: moved, kind: 'created' },
  ])
  assert.deepEqual(readTurnChangeFile(root, 'turn1', chapter), { path: chapter, before: original, after: null })
  assert.deepEqual(readTurnChangeFile(root, 'turn1', moved), { path: moved, before: null, after: movedRaw })
  assert.match(movedRaw, /new text/)
  assert.deepEqual(readTurnChangeFile(root, 'turn2', moved), { path: moved, before: movedRaw, after: 'second turn' })

  const reverted = beginTurnChanges(root, 'reverted')
  await changeResources(root, [moved], tx => tx.edit(moved, ''), { onFilesCommitted: reverted.record })
  await changeResources(root, [moved], tx => tx.edit(moved, 'manual edit after both turns'), { onFilesCommitted: reverted.record })
  reverted.finish('completed')
  assert.equal(getTurnChangeSummary(root, 'reverted'), null)
  assert.throws(() => getTurnChangeSummary(root, '../outside'), /标识无效/)
  assert.equal(clearTurnChanges(root), 3)
  assert.equal(getTurnChangeSummary(root, 'turn1'), null)
  assert.equal((await reopened.query(moved, tx => tx.snapshot(moved))).raw, 'manual edit after both turns')
  await releaseWritingStatistics(root)
  await releaseProjectVfs(root)
  await releaseProjectVfs(second)
}

async function verifyRecovery() {
  const root = folder('recovery')
  const pool = await getProjectVfs(root)
  const first = '/fiction/first.md', second = '/fiction/second.md'
  await pool.transaction('/fiction', async tx => {
    await tx.declare(first, 'file')
    await tx.declare(second, 'file')
    await tx.edit(first, 'first baseline')
    await tx.edit(second, 'second baseline')
  })
  const rename = fs.renameSync
  let attempts = 0
  try {
    fs.renameSync = (source, target) => {
      if (path.basename(target) === 'second.md') throw new Error('second publication failed')
      if (path.basename(target) === 'first.md' && ++attempts > 1) throw new Error('rollback interrupted')
      return rename(source, target)
    }
    await reject(() => changeResources(root, [first, second], async tx => {
      await tx.edit(first, 'partly published')
      await tx.edit(second, 'publication fails')
    }), 'CONFLICT')
    assert.equal(raw(root, 'vfs/fiction/first.md'), 'partly published')
    await reject(() => pool.read(first), 'CONFLICT')
  } finally { fs.renameSync = rename }
  await initializeProjectCommits(root)
  assert.equal(raw(root, 'vfs/fiction/first.md'), 'first baseline')
  assert.equal(raw(root, 'vfs/fiction/second.md'), 'second baseline')
  assert.equal((await pool.read(first)).text, 'first baseline')
  assert.deepEqual(fs.readdirSync(path.join(root, 'commits/pending')), [])
  fs.writeFileSync(path.join(root, 'outside.md'), 'original')
  for (const address of ['vfs:outside.md', 'vfs:vfs/outside.md', 'vfs:vfs/unknown/chapter.md', 'vfs:vfs/fiction/../../outside.md', '.llm.yaml']) {
    assert.equal((await commitProjectPlan(root, [{ path: address, before: null, after: 'unexpected write' }])).status, 'invalid')
  }
  assert.equal(raw(root, 'outside.md'), 'original')
  assert(!exists(root, 'vfs/outside.md'))
  assert(!exists(root, 'vfs/unknown'))
  assert(!exists(root, '.llm.yaml'))
  await releaseProjectVfs(root)
}

async function verifyRenameOrder() {
  const root = folder('rename-order')
  for (const name of ['a.md', 'b.md', 'c.md']) {
    assert.equal((await createTreeEntry(root, '/fiction', name, 'file')).value.success, true)
  }
  const customOrder = ['/fiction/c.md', '/fiction/b.md', '/fiction/a.md']
  assert.equal((await reorderFiles(root, '/fiction', ['c.md', 'b.md', 'a.md'])).value.success, true)
  for (const invalid of [['a.md'], ['a.md', 'a.md', 'c.md'], ['a.md', 'c.md', '../b.md']]) {
    assert.equal((await reorderFiles(root, '/fiction', invalid)).value.success, false)
  }
  assert.equal((await renameTreeEntry(root, '/fiction/b.md', 'a.md')).value.success, false)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), customOrder)
  assert.equal((await renameTreeEntry(root, '/fiction/b.md', 'chapter.md')).value.success, true)

  await releaseProjectVfs(root)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), ['/fiction/c.md', '/fiction/chapter.md', '/fiction/a.md'])
  assert.equal((await createTreeEntry(root, '/fiction', 'volume', 'directory')).value.success, true)
  assert.equal((await createTreeEntry(root, '/fiction/volume', 'opening.md', 'file')).value.success, true)
  assert.equal((await moveTreeEntry(root, '/fiction/chapter.md', '/fiction/volume')).value.success, true)
  assert.deepEqual((await projectTree(root, '/fiction/volume')).map(item => item.name), ['opening.md', 'chapter.md'])
  const chapter = '/fiction/volume/chapter.md'
  const rootNames = async () => (await projectTree(root, '/fiction')).map(item => item.name)
  const stale = await moveTreeEntry(root, chapter, '/fiction', ['chapter.md', 'volume'])
  assert.equal(stale.value.success, false)
  assert.equal(stale.change, undefined)
  assert.deepEqual(await rootNames(), ['c.md', 'a.md', 'volume'])
  assert.deepEqual((await projectTree(root, '/fiction/volume')).map(item => item.name), ['opening.md', 'chapter.md'])
  const positioned = ['c.md', 'chapter.md', 'a.md', 'volume']
  const moved = await moveTreeEntry(root, chapter, '/fiction', positioned)
  assert.equal(moved.value.success, true)
  assert.equal(moved.change.previousPath, chapter)
  await releaseProjectVfs(root)
  assert.deepEqual(await rootNames(), positioned)
  assert.deepEqual((await projectTree(root, '/fiction/volume')).map(item => item.name), ['opening.md'])
  await releaseProjectVfs(root)
}

async function verifyMovePublication() {
  const root = folder('move-publication')
  const pool = await getProjectVfs(root)
  const from = '/fiction/from'
  const to = '/fiction/to'
  const source = from + '/chapter.md'
  const destination = to + '/chapter.md'
  const guard = '/fiction/from-notes.md'
  await changeResources(root, [from, guard], async tx => {
    await tx.declare(from, 'directory')
    await tx.declare(source, 'file')
    await tx.edit(source, 'new chapter')
    await tx.declare(guard, 'file')
    await tx.edit(guard, 'original guard')
  })
  fs.mkdirSync(path.join(root, 'vfs/fiction/to'))
  fs.writeFileSync(path.join(root, 'vfs/fiction/to/.directory.md'), 'obsolete directory description')
  fs.writeFileSync(path.join(root, 'vfs/fiction/to/chapter.md'), 'old chapter')
  fs.writeFileSync(path.join(root, 'vfs/fiction/to/extra.md'), 'unlisted extra')
  assert.equal(await pool.exist(to), false)
  const rename = fs.renameSync
  const failed = beginTurnChanges(root, 'failed-move')
  try {
    fs.renameSync = (file, target) => {
      if (target === path.join(root, 'vfs/fiction/from-notes.md')) throw new Error('injected publication failure')
      return rename(file, target)
    }
    await reject(() => changeResources(root, [from, guard], async tx => {
      await tx.move(from, to)
      await tx.edit(guard, 'failed guard edit')
    }, { onFilesCommitted: failed.record }), 'IO_ERROR')
  } finally { fs.renameSync = rename }
  failed.finish('failed')
  assert.equal(getTurnChangeSummary(root, 'failed-move'), null)
  assert.equal(raw(root, 'vfs/fiction/to/.directory.md'), 'obsolete directory description')
  assert.equal(raw(root, 'vfs/fiction/to/chapter.md'), 'old chapter')
  assert.equal(await pool.exist(source), true)
  assert.equal(await pool.exist(to), false)
  await reject(() => changeResources(root, [from], async tx => {
    await tx.move(from, to)
    fs.writeFileSync(path.join(root, 'vfs/fiction/to/chapter.md'), 'external edit')
  }), 'CONFLICT')
  assert.equal(raw(root, 'vfs/fiction/to/chapter.md'), 'external edit')
  assert.equal(await pool.exist(source), true)
  assert.equal(await pool.exist(to), false)
  const turn = beginTurnChanges(root, 'directory-move')
  await changeResources(root, [from, guard], async tx => {
    await tx.move(from, to)
    await tx.edit(guard, 'updated sibling')
  }, { onFilesCommitted: turn.record })
  turn.finish('completed')
  const reviewed = getTurnChangeSummary(root, 'directory-move').files
  assert.equal(reviewed.find(file => file.path === to + '/.directory.md')?.kind, 'created')
  assert.equal(reviewed.find(file => file.path === from + '/.directory.md')?.kind, 'deleted')
  assert.equal(reviewed.find(file => file.path === to + '/.directory.md')?.displayPath, to)
  assert.equal(reviewed.find(file => file.path === from + '/.directory.md')?.displayPath, from)
  assert.equal(reviewed.find(file => file.path === guard)?.kind, 'modified')
  assert.deepEqual(readTurnChangeFile(root, 'directory-move', guard), { path: guard, before: 'original guard', after: 'updated sibling' })
  assert.deepEqual(readTurnChangeFile(root, 'directory-move', source), { path: source, before: 'new chapter', after: null })
  assert.deepEqual(readTurnChangeFile(root, 'directory-move', destination), { path: destination, before: null, after: 'new chapter' })
  assert.equal((await pool.read(destination)).text, 'new chapter')
  assert.equal(await pool.exist(from), false)
  assert.equal(await pool.exist(to + '/extra.md'), false)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), [to, guard])
  assert.equal(raw(root, 'vfs/fiction/to/extra.md'), 'unlisted extra')

  await reject(() => revertTurnChanges(root, 'directory-move', source), 'CONFLICT')
  fs.writeFileSync(path.join(root, 'vfs/fiction/to/chapter.md'), 'later external edit')
  await reject(() => revertTurnChanges(root, 'directory-move'), 'CONFLICT')
  assert.equal(raw(root, 'vfs/fiction/to/chapter.md'), 'later external edit')
  assert.equal(raw(root, 'vfs/fiction/from-notes.md'), 'updated sibling', 'A conflict blocks the whole reversal')
  assert.deepEqual(getTurnChangeSummary(root, 'directory-move').files, reviewed)
  fs.writeFileSync(path.join(root, 'vfs/fiction/to/chapter.md'), 'new chapter')

  saveDocumentDraft(root, destination, { content: 'later draft', digest: 'draft', baseline: 'new chapter' })
  await reject(() => revertTurnChanges(root, 'directory-move', destination), 'CONFLICT')
  assert.equal(await pool.exist(destination), true)
  saveDocumentDraft(root, destination, null)

  const single = await revertTurnChanges(root, 'directory-move', destination)
  assert.deepEqual(single.summary.files.filter(file => file.reverted).map(file => file.path), [destination])
  assert.deepEqual(single.notifications[0].resourceIds, [destination, to])
  assert.equal(await pool.exist(destination), false)
  assert.equal(await pool.exist(to), true)
  assert.equal(raw(root, 'vfs/fiction/to/chapter.md'), 'new chapter', 'Undeclaring a resource retains its file on disk')
  assert.equal(raw(root, 'vfs/fiction/from-notes.md'), 'updated sibling')

  try {
    fs.renameSync = (file, target) => {
      if (target === path.join(root, 'vfs/fiction/from-notes.md')) throw new Error('injected revert publication failure')
      return rename(file, target)
    }
    await reject(() => revertTurnChanges(root, 'directory-move'), 'IO_ERROR')
  } finally { fs.renameSync = rename }
  assert.deepEqual(getTurnChangeSummary(root, 'directory-move'), single.summary)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), [to, guard])
  assert.equal(raw(root, 'vfs/fiction/from-notes.md'), 'updated sibling')

  const all = await revertTurnChanges(root, 'directory-move')
  assert.ok(all.summary.files.every(file => file.reverted))
  assert.equal(raw(root, 'vfs/fiction/from-notes.md'), 'original guard')
  assert.equal(await pool.exist(to), false)
  assert.equal((await pool.read(source)).text, 'new chapter')
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), [from, guard])
  assert.equal(readTurnChangeFile(root, 'directory-move', guard).after, 'updated sibling')
  assert.deepEqual((await revertTurnChanges(root, 'directory-move')).notifications, [])
  await releaseProjectVfs(root)
  assert.deepEqual(getTurnChangeSummary(root, 'directory-move'), all.summary)
}

async function verifyRevertDetachedFile() {
  const root = folder('revert-detached')
  const file = '/fiction/scene.md'
  const directory = '/fiction/.directory.md'
  await changeResources(root, [file], async tx => {
    await tx.declare(file, 'file')
    await tx.edit(file, 'original')
  })
  const turn = beginTurnChanges(root, 'edited-then-deleted')
  await changeResources(root, [file], tx => tx.edit(file, 'intermediate'), { onFilesCommitted: turn.record })
  await changeResources(root, [file], tx => tx.delete(file), { onFilesCommitted: turn.record })
  turn.finish('completed')
  assert.equal(raw(root, 'vfs/fiction/scene.md'), 'intermediate')
  fs.writeFileSync(path.join(root, 'vfs/fiction/scene.md'), 'unrelated external edit to detached file')
  await reject(() => revertTurnChanges(root, 'edited-then-deleted', file), 'CONFLICT')
  fs.writeFileSync(path.join(root, 'vfs/fiction/scene.md'), 'intermediate')
  const result = await revertTurnChanges(root, 'edited-then-deleted', file)
  assert.equal(result.summary.files.find(entry => entry.path === directory).reverted, true)
  assert.equal(raw(root, 'vfs/fiction/scene.md'), 'original')
  assert.equal((await readManuscript(root, file)).content, 'original')

  const interleaved = beginTurnChanges(root, 'interleaved-edit')
  await changeResources(root, [file], tx => tx.edit(file, 'agent first edit'), { onFilesCommitted: interleaved.record })
  await changeResources(root, [file], tx => tx.edit(file, 'author edit between writes'))
  await changeResources(root, [file], tx => tx.edit(file, 'agent second edit'), { onFilesCommitted: interleaved.record })
  interleaved.finish('completed')
  await reject(() => revertTurnChanges(root, 'interleaved-edit', file), 'CONFLICT')
  assert.equal(raw(root, 'vfs/fiction/scene.md'), 'agent second edit')

  const prologue = '/fiction/prologue.md'
  const newFile = '/fiction/new.md'
  await changeResources(root, [prologue], async tx => {
    await tx.declare(prologue, 'file', 0)
    await tx.edit(prologue, 'original prologue')
  })
  const structure = beginTurnChanges(root, 'restore-order')
  await changeResources(root, [file, prologue, newFile], async tx => {
    await tx.delete(file)
    await tx.declare(newFile, 'file')
    await tx.edit(newFile, 'new chapter')
    await tx.edit(prologue, 'edited prologue')
  }, { onFilesCommitted: structure.record })
  structure.finish('completed')
  await revertTurnChanges(root, 'restore-order', file)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), [prologue, file, newFile])
  const directoryOnly = await revertTurnChanges(root, 'restore-order', directory)
  assert.deepEqual(directoryOnly.summary.files.filter(entry => !entry.reverted).map(entry => entry.path), [prologue])
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), [prologue, file])
  assert.equal(raw(root, 'vfs/fiction/prologue.md'), 'edited prologue')
  await revertTurnChanges(root, 'restore-order', prologue)
  assert.equal(raw(root, 'vfs/fiction/prologue.md'), 'original prologue')
  await releaseProjectVfs(root)
}

async function main() {
  const ai = path.resolve(__dirname, '../resources/ai')
  configureProjectVfs(ai)
  initializeRuntimeConfiguration(ai)
  initializeToolRegistryConfiguration(ai)
  verifyMountPaths()
  await verifyCore()
  await verifyRenameOrder()
  await verifyWorkspaceFolders()
  await verifyCacheCleanup()
  await verifyWorkersDoNotHoldWrites()
  await verifyMemoryLearning()
  await verifyProject()
  await verifyRecovery()
  await verifyMovePublication()
  await verifyRevertDetachedFile()
  console.log('Verified disk-backed resource reads, declared membership, cache cleanup, concurrent saves during search and counting, turn comparisons and reversal, Skill lifecycle and writing statistics.')
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => {
  assert.equal(path.dirname(path.resolve(sandbox)), path.resolve(temp))
  fs.rmSync(sandbox, { recursive: true, force: true })
})
