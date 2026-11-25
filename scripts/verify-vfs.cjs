const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('./register-typescript.cjs')
const { Vfs, isWithinMount } = require('../src/main/project/vfs/index.ts')
const { Resource } = require('../src/main/project/vfs/resource.ts')
const { changeResources, configureProjectVfs, getProjectVfs, releaseProjectVfs, updateBundledSkills } = require('../src/main/project/project-vfs.ts')
const { readManuscript, saveManuscript } = require('../src/main/project/manuscript-service.ts')
const { createTreeEntry, moveTreeEntry, projectTree, renameTreeEntry, reorderFiles } = require('../src/main/project/file-tree-service.ts')
const { listMemoryDocuments, readCreativeMemory, readMemoryForPrompt, saveCreativeMemory } = require('../src/main/project/memory-service.ts')
const { listPlotSketches, createPlotSketchChain, createPlotSketch, updatePlotSketch, configurePlotChains, setPlotSketchChainOrder } = require('../src/main/project/plot-service.ts')
const { sha256Hex } = require('../src/main/desktop/content-hash.ts')
const { setVfsSkillEnabled, listVfsSkills } = require('../src/main/project/skill-service.ts')
const { beginTurnChanges, clearTurnChanges, getTurnChangeSummary, readTurnChangeFile } = require('../src/main/project/turn-change-store.ts')
const { ProjectSkillResources } = require('../src/main/llm/registry/skill-registry.ts')
const { initializeRuntimeConfiguration } = require('../src/main/llm/runtime/runtime-config.ts')
const { initializeToolRegistryConfiguration, createProjectTools } = require('../src/main/llm/registry/tool-registry.ts')
const { createReadTool } = require('../src/main/llm/tools/read.ts')
const { searchProject } = require('../src/main/project/search/project-search-service.ts')
const { getProjectWritingStatistics, releaseWritingStatistics } = require('../src/main/project/vfs-statistics.ts')
const { initializeProjectCommits } = require('../src/main/project/project-commit.ts')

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
  fs.mkdirSync(path.join(root, 'nested'))
  fs.writeFileSync(path.join(root, '.directory.md'), '---\nchildren:\n  - { name: nested, kind: directory }\n---\n')
  const nested = path.join(root, 'mounted')
  const observed = []
  const operations = []
  let fail = false
  const pool = new Vfs(root, {
    async commit(changes) {
      operations.push(changes.map(({ path }) => path))
      if (fail) throw new Error('Injected save failure')
      for (const item of changes) fs.writeFileSync(item.physicalPath, item.after)
    },
    log: (error, address, phase) => observed.push([phase, address]),
  })
  const childHook = pool.mount('/nested', nested)
  const rootHook = pool.mount('/', root)
  rootHook.prepare_edit_hook = address => { observed.push(['root', address]) }
  childHook.prepare_edit_hook = async address => { await Promise.resolve(); observed.push(['child', address]) }
  childHook.after_edit_hook = address => { observed.push(['after', address]); throw new Error('after hook fault') }
  await pool.mutate('/nested', tx => tx.declare('/nested/source.md', 'file'))
  assert.deepEqual(observed, [['root', '/nested'], ['child', '/nested'], ['after', '/nested'], ['after_edit', '/nested']])
  assert(!exists(root, 'mounted/source.md'), 'Declaring a file must not physically create it')
  assert.deepEqual(operations.at(-1), ['/nested'])
  assert.equal(await pool.exist('/nested2'), false)
  const bomHeader = '\uFEFF---\r\n# retained\r\na: x\r\n---\r\n'
  await pool.edit('/nested/source.md', bomHeader + 'first\rsecond\n\n')
  const page = await pool.read('/nested/source.md', 2, 1)
  assert.equal(page.text, bomHeader + 'second\n')
  assert.equal(page.pagination.total, 3)
  assert.equal((await pool.read('/nested/source.md', 10)).text, bomHeader)
  assert.equal((await pool.read('/nested', 99, 1)).pagination, null)
  await pool.mutate('/nested/source.md', tx => tx.content('/nested/source.md', 'first\nfirst'))
  assert.equal(raw(root, 'mounted/source.md'), bomHeader + 'first\nfirst')
  await reject(() => pool.edit('/nested/source.md', 'first', 'x'), 'MATCH_AMBIGUOUS')
  await reject(() => pool.edit('/nested/source.md', 'absent', 'x'), 'MATCH_NOT_FOUND')
  await pool.attribute('/nested/source.md', 'a.b', { x: [1, null] })
  assert.deepEqual((await pool.query('/nested/source.md', tx => tx.snapshot('/nested/source.md'))).attributes['a.b'], { x: [1, null] })
  const sample = { nested: ['true', '含"引号"与\\反斜杠\n换行', ''], count: 3, active: true, empty: null }
  await pool.attribute('/nested/source.md', 'sample', sample)
  const quoted = new Resource(raw(root, 'mounted/source.md'))
  assert.match(quoted.attribution, /^\uFEFF---\r\n# retained\r\na: "x"\r\n/)
  assert.match(quoted.attribution, /- "true"\r\n/)
  assert.match(quoted.attribution, /- "含\\"引号\\"与\\\\反斜杠\\n换行"\r\n/)
  assert.match(quoted.attribution, /- ""\r\n/)
  assert.match(quoted.attribution, /count: 3\r\n.*active: true\r\n.*empty: null\r\n/)
  assert.deepEqual(quoted.properties().attributes.sample, sample)
  assert.equal(quoted.content, 'first\nfirst')
  await reject(() => pool.attribute('/nested/source.md', 'bad', NaN), 'INVALID_FORMAT')
  assert.equal(new Resource('---\nnull\n---\nx').withAttribute('a', true, '/x'), '---\na: true\n---\nx')
  assert.equal(new Resource('\n---\nname: sample\n---\n正文').attributionLength, 0)
  const invalid = new Resource('---\na: 1\na: 2\n---\ntext')
  assert.equal(invalid.attributionLength, 0)
  assert(invalid.properties().error)
  const before = raw(root, 'mounted/source.md')
  fail = true
  await reject(() => pool.move('/nested/source.md', '/nested/new.md'), 'IO_ERROR')
  assert.equal(await pool.exist('/nested/new.md'), false)
  assert.equal((await pool.read('/nested/source.md')).text, before)
  assert.equal(raw(root, 'mounted/source.md'), before)
  assert(!exists(root, 'mounted/new.md'), 'A failed move must not create its target during preparation')
  fail = false
  await pool.move('/nested/source.md', '/nested/new.md')
  assert.equal(await pool.exist('/nested/source.md'), false)
  assert.equal(raw(root, 'mounted/source.md'), before)
  fs.writeFileSync(path.join(nested, 'source.md'), 'undeclared old draft')
  await pool.move('/nested/new.md', '/nested/source.md')
  assert.equal(raw(root, 'mounted/source.md'), before)
  fs.writeFileSync(path.join(nested, 'new.md'), 'undeclared old copy')
  assert.equal((await pool.copy('/nested/source.md', '/nested/new.md')).path, '/nested/new.md')
  assert.equal(raw(root, 'mounted/new.md'), before)
  await reject(() => pool.move('/nested/source.md', '/nested/new.md'), 'CONFLICT')
  assert.equal((await pool.read('/nested/source.md')).text, before)
  await pool.move('/nested/source.md', '/nested/renamed.md')
  assert.equal(raw(root, 'mounted/renamed.md'), before)
  fs.writeFileSync(path.join(nested, 'renamed.md'), 'external state')
  assert.equal((await pool.read('/nested/renamed.md')).text, before, 'Read must use the resident resource')
  await pool.store('/nested/renamed.md')
  assert.equal(raw(root, 'mounted/renamed.md'), before, 'Explicit store must publish even over an external baseline')
  fs.unlinkSync(path.join(nested, 'renamed.md'))
  await pool.store('/nested/renamed.md')
  assert.equal(raw(root, 'mounted/renamed.md'), before, 'Explicit store must recreate a missing resident file')
  await pool.close()
  await reject(() => pool.read('/nested/renamed.md'), 'CONFLICT')
}

async function verifyPlotOrder() {
  const root = folder('plot-order')
  const pool = await getProjectVfs(root)
  const { chain: main } = (await createPlotSketchChain(root, { title: '主线' })).value
  const { chain: side } = (await createPlotSketchChain(root, { title: '支线' })).value
  const { sketch: first } = (await createPlotSketch(root, { chainId: main.id, title: '开始', content: '第一段' })).value
  const { sketch: second } = (await createPlotSketch(root, { chainId: main.id, title: '结束', content: '第二段' })).value
  const { sketch: extra } = (await createPlotSketch(root, { chainId: side.id, title: '插曲', content: '第三段' })).value
  const { chains } = await listPlotSketches(root)
  const reads = []
  pool.mount('/sketch', '.Qings/vfs/sketch').prepare_read_hook = address => { reads.push(address) }
  const order = { chainId: main.id, orderedSketchIds: [second.id, first.id], expectedDigest: chains[0].digest }
  const reordered = await setPlotSketchChainOrder(root, order)
  assert(reads.every(address => address === '/sketch' || address === main.id), `Within-chain reorder read unrelated resources: ${reads.join(', ')}`)
  assert.equal(reordered.value.status, 'committed')
  assert.deepEqual(reordered.value.chain.sketchIds, order.orderedSketchIds)
  assert.deepEqual(reordered.change.plotOrder, { chain: reordered.value.chain })
  await reject(() => setPlotSketchChainOrder(root, order), 'CONFLICT')
  const currentOrder = { ...order, expectedDigest: reordered.value.chain.digest }
  await reject(() => setPlotSketchChainOrder(root, { ...currentOrder, orderedSketchIds: [second.id, second.id] }), 'INVALID_FORMAT')
  assert.equal((await setPlotSketchChainOrder(root, currentOrder)).value.status, 'unchanged')

  reads.length = 0
  const configure = { orderedChainIds: [side.id, main.id], expectedDigest: sha256Hex(JSON.stringify([main.id, side.id])) }
  const configured = await configurePlotChains(root, configure)
  assert(reads.every(address => address === '/sketch'), `Chain reorder read unrelated resources: ${reads.join(', ')}`)
  assert.equal(configured.value.status, 'committed')
  assert.deepEqual(configured.change.plotOrder, { chainOrder: configure.orderedChainIds })
  await reject(() => configurePlotChains(root, configure), 'CONFLICT')
  await releaseProjectVfs(root)

  const persisted = await listPlotSketches(root)
  assert.deepEqual(persisted.chains.map(chain => chain.id), configure.orderedChainIds)
  assert.deepEqual(persisted.chains[1].sketchIds, order.orderedSketchIds)
  const moved = await setPlotSketchChainOrder(root, { ...currentOrder, orderedSketchIds: [second.id, extra.id, first.id] })
  assert.deepEqual(moved.value.chain.sketchIds, [second.id, '/sketch/主线/插曲.md', first.id])
  assert.deepEqual(moved.value.delta.deletedIds, [extra.id])
  assert.equal((await (await getProjectVfs(root)).read('/sketch/主线/插曲.md')).text, '第三段')
  await releaseProjectVfs(root)
}

async function verifyProject() {
  const root = folder('project')
  const second = folder('other')
  fs.writeFileSync(path.join(root, 'unlisted.md'), 'needle unlisted')
  const pool = await getProjectVfs(root)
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
  assert(!exists(root, 'chapter.md'))
  const header = '---\n# keep\nrelated: /sketch/主线\nmarker: header-only\n---\n'
  await call('write', { path: chapter, mode: 'overwrite', content: header + 'one\r\nneedle' })
  assert.equal(notifications.length, 2)
  assert.equal(notifications.at(-1).resourceId, chapter)
  const initial = await readManuscript(root, chapter)
  assert.equal(initial.content, 'one\r\nneedle')
  assert.equal(Object.hasOwn(initial, 'related'), false)
  await saveManuscript(root, chapter, 'one\r\nneedle text', initial.digest)
  assert.equal(raw(root, 'chapter.md'), header + 'one\r\nneedle text')
  await reject(() => saveManuscript(root, chapter, 'stale', initial.digest), 'CONFLICT')
  await Promise.all(['A', 'B', 'C'].map(content => call('write', { path: chapter, mode: 'append', content })))
  assert.match((await readManuscript(root, chapter)).content, /ABC$/)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => [item.id, item.path]), [[chapter, chapter]])
  assert.deepEqual(await getProjectWritingStatistics(root), { total: 16, files: { [chapter]: 16 } })
  assert.deepEqual(await getProjectWritingStatistics(root, [chapter]), { total: 16, files: { [chapter]: 16 } })
  assert.equal(await (await getProjectVfs(second)).exist(chapter), false)
  const chain = (await createPlotSketchChain(root, { title: '主线' })).value.chain
  const sketch = (await createPlotSketch(root, { chainId: chain.id, title: '草图', content: 'needle sketch' })).value.sketch
  assert.equal((await listPlotSketches(root)).sketches[0].type, '其他')
  assert.equal((await pool.read(sketch.path)).text, 'needle sketch')
  const skillPath = '/skill/example/SKILL.md'
  await changeResources(root, ['/skill'], async tx => {
    await tx.declare('/skill/example', 'directory')
    await tx.declare(skillPath, 'file')
  })
  assert(!exists(root, '.Qings/vfs/skill/example/SKILL.md'))
  assert(!(await ProjectSkillResources.load(root)).getSessionSkills().some(item => item.name === 'example'))
  await pool.edit(skillPath, '---\nname: example\ndescription: useful\nmetadata:\n  qings-enabled: 0\nlicense: [one, two]\n---\nneedle skill')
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
  await setVfsSkillEnabled(root, 'media-design', false)
  await releaseProjectVfs(root)
  const reopened = await getProjectVfs(root)
  assert.equal((await reopened.read('/fiction')).text, directoryRaw)
  assert.equal((await ProjectSkillResources.load(root)).getSessionSkills().find(item => item.name === 'media-design').disableModelInvocation, true)
  await updateBundledSkills(root)
  assert.equal((await ProjectSkillResources.load(root)).getSessionSkills().find(item => item.name === 'media-design').disableModelInvocation, false)
  assert.match((await reopened.read(bundledPath, 1, -1)).text, /name: "media-design"/)
  assert(await reopened.exist('/skill/renamed/SKILL.md'))
  const memory = '/memory/memory.md'
  const firstRead = await createReadTool(context).execute('missing', { requests: [{ path: memory }] })
  assert.equal(firstRead.details.items[0].code, 'NOT_FOUND')
  assert.equal((await readMemoryForPrompt(root)).value, '')
  await call('write', { path: memory, mode: 'overwrite', content: 'needle memory' })
  const memoryBody = '---\r\ncustom: { tags: [one, two] }\r\n---\r\nneedle memory'
  await saveCreativeMemory(root, memory, memoryBody, (await readCreativeMemory(root, memory)).digest)
  assert.equal((await readCreativeMemory(root, memory)).content, memoryBody)
  assert.equal((await reopened.query(memory, tx => tx.snapshot(memory))).attributes.custom, undefined)
  assert.equal(new Resource(raw(root, '.Qings/vfs/memory/memory.md')).content, memoryBody)
  await call('write', { path: memory, mode: 'overwrite', content: memoryBody })
  const rawMemory = await reopened.query(memory, tx => tx.snapshot(memory))
  assert.deepEqual(rawMemory.attributes.custom, { tags: ['one', 'two'] })
  assert.equal(rawMemory.content, 'needle memory')
  const headerAtEof = memoryBody.slice(0, -'\r\nneedle memory'.length)
  await call('write', { path: memory, mode: 'overwrite', content: headerAtEof })
  await saveCreativeMemory(root, memory, 'needle memory', (await readCreativeMemory(root, memory)).digest)
  assert.equal((await reopened.query(memory, tx => tx.snapshot(memory))).raw, memoryBody)
  await changeResources(root, ['/memory'], async tx => {
    await tx.declare('/memory/sub', 'directory')
    await tx.edit('/memory/sub', directoryBody)
    await tx.declare('/memory/sub/fact.md', 'file')
    await tx.edit('/memory/sub/fact.md', 'nested')
  })
  assert.equal((await reopened.query('/memory/sub', tx => tx.snapshot('/memory/sub'))).content, directoryBody)
  assert.equal((await listMemoryDocuments(root)).length, 2)
  await call('move', { from: memory, to: '/memory/backup.md' })
  assert.equal(await reopened.exist(memory), false)
  assert.equal((await readMemoryForPrompt(root)).value, memoryBody)
  const result = await searchProject(root, { partitions: ['fiction', 'memory', 'skill', 'sketch'] }, { path: '/', query: 'needle', limit: -1 })
  assert.deepEqual(new Set(result.hits.map(item => item.path)), new Set([chapter, sketch.path, '/skill/renamed/SKILL.md', memory, '/memory/backup.md']))
  assert.equal(result.hits.find(item => item.path === chapter).line, 2)
  assert.equal((await searchProject(root, { partitions: ['fiction'] }, { path: chapter, query: 'header-only' })).pagination.total, 0)
  const restricted = createReadTool({ rootPath: root, resourceAccess: { workspace: 'read' }, workspaceReadPaths: [chapter] })
  const reads = (await restricted.execute('read', { requests: [{ path: '/' }, { path: chapter, offset: 2 }, { path: '/memory' }] })).details.items
  assert.deepEqual(new Resource(reads[0].text).properties().attributes.children, [{ name: 'fiction', kind: 'directory' }])
  assert.equal(reads[1].pagination.offset, 2)
  assert.equal(reads[2].code, 'UNSUPPORTED')
  const turn = beginTurnChanges(root, 'turn1')
  const secondTurn = beginTurnChanges(root, 'turn2')
  assert.throws(() => clearTurnChanges(root), /运行中的 AI 任务/)
  const agentTools = createProjectTools({ ...context, onFilesCommitted: turn.record })
  const apply = (name, args) => agentTools.find(tool => tool.name === name).execute(name, args)
  const moved = '/fiction/renamed.md'
  const original = (await reopened.query(chapter, tx => tx.snapshot(chapter))).raw
  await apply('move', { from: chapter, to: moved })
  await apply('edit', { path: moved, old_text: 'needle textABC', new_text: 'intermediate' })
  await apply('edit', { path: moved, old_text: 'intermediate', new_text: 'new text' })
  const movedRaw = (await reopened.query(moved, tx => tx.snapshot(moved))).raw
  await changeResources(root, [moved], tx => tx.edit(moved, 'second turn'), { onFilesCommitted: secondTurn.record })
  await reopened.edit(moved, 'manual edit after both turns')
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
  assert.equal(clearTurnChanges(root), 2)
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
  await pool.mutate('/fiction', async tx => {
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
    assert.equal(raw(root, 'first.md'), 'partly published')
    await reject(() => pool.read(first), 'CONFLICT')
  } finally { fs.renameSync = rename }
  await initializeProjectCommits(root)
  assert.equal(raw(root, 'first.md'), 'first baseline')
  assert.equal(raw(root, 'second.md'), 'second baseline')
  assert.equal((await pool.read(first)).text, 'first baseline')
  assert.deepEqual(fs.readdirSync(path.join(root, '.Qings/commits/pending')), [])
  await releaseProjectVfs(root)
}

async function verifyRenameOrder() {
  const root = folder('rename-order')
  for (const name of ['a.md', 'b.md', 'c.md']) {
    assert.equal((await createTreeEntry(root, '/fiction', name, 'file')).value.success, true)
  }
  const customOrder = ['/fiction/c.md', '/fiction/b.md', '/fiction/a.md']
  assert.equal((await reorderFiles(root, '/fiction', customOrder)).value.success, true)
  assert.equal((await renameTreeEntry(root, '/fiction/b.md', 'a.md')).value.success, false)
  assert.deepEqual((await projectTree(root, '/fiction')).map(item => item.path), customOrder)
  assert.equal((await renameTreeEntry(root, '/fiction/b.md', 'chapter.md')).value.success, true)

  const chain = (await createPlotSketchChain(root, { title: '主线' })).value.chain
  const sketches = []
  for (const title of ['开端', '转折', '结局']) {
    sketches.push((await createPlotSketch(root, { chainId: chain.id, title, content: title })).value.sketch)
  }
  const [, middle] = sketches
  const renamed = await updatePlotSketch(root, { path: middle.path, expectedDigest: middle.digest, title: '新转折' })
  const sketchOrder = [sketches[0].id, `${chain.id}/新转折.md`, sketches[2].id]

  await releaseProjectVfs(root)
  assert.deepEqual({
    chapters: (await projectTree(root, '/fiction')).map(item => item.path),
    sketches: (await listPlotSketches(root)).chains[0].sketchIds,
  }, {
    chapters: ['/fiction/c.md', '/fiction/chapter.md', '/fiction/a.md'],
    sketches: sketchOrder,
  })
  assert.deepEqual(renamed.value.delta.chains[0].sketchIds, sketchOrder)

  assert.equal((await createTreeEntry(root, '/fiction', 'volume', 'directory')).value.success, true)
  assert.equal((await createTreeEntry(root, '/fiction/volume', 'opening.md', 'file')).value.success, true)
  assert.equal((await moveTreeEntry(root, '/fiction/chapter.md', '/fiction/volume')).value.success, true)
  assert.deepEqual((await projectTree(root, '/fiction/volume')).map(item => item.name), ['opening.md', 'chapter.md'])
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
  fs.mkdirSync(path.join(root, 'to'))
  fs.writeFileSync(path.join(root, 'to/.directory.md'), 'obsolete directory description')
  fs.writeFileSync(path.join(root, 'to/chapter.md'), 'old chapter')
  fs.writeFileSync(path.join(root, 'to/extra.md'), 'unlisted extra')
  assert.equal(await pool.exist(to), false)
  const rename = fs.renameSync
  const failed = beginTurnChanges(root, 'failed-move')
  try {
    fs.renameSync = (file, target) => {
      if (target === path.join(root, 'from-notes.md')) throw new Error('injected publication failure')
      return rename(file, target)
    }
    await reject(() => changeResources(root, [from, guard], async tx => {
      await tx.move(from, to)
      await tx.edit(guard, 'failed guard edit')
    }, { onFilesCommitted: failed.record }), 'IO_ERROR')
  } finally { fs.renameSync = rename }
  failed.finish('failed')
  assert.equal(getTurnChangeSummary(root, 'failed-move'), null)
  assert.equal(raw(root, 'to/.directory.md'), 'obsolete directory description')
  assert.equal(raw(root, 'to/chapter.md'), 'old chapter')
  assert.equal(await pool.exist(source), true)
  assert.equal(await pool.exist(to), false)
  await reject(() => changeResources(root, [from], async tx => {
    await tx.move(from, to)
    fs.writeFileSync(path.join(root, 'to/chapter.md'), 'external edit')
  }), 'CONFLICT')
  assert.equal(raw(root, 'to/chapter.md'), 'external edit')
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
  assert.equal(raw(root, 'to/extra.md'), 'unlisted extra')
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
  await verifyPlotOrder()
  await verifyProject()
  await verifyRecovery()
  await verifyMovePublication()
  console.log('Verified isolated VFS, provider and hooks, turn file comparisons, shared Qings adapters, Skill lifecycle and current-body search/statistics.')
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => {
  assert.equal(path.dirname(path.resolve(sandbox)), path.resolve(temp))
  fs.rmSync(sandbox, { recursive: true, force: true })
})
