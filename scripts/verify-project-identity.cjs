const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const temp = fs.realpathSync(os.tmpdir())
  const sandbox = fs.mkdtempSync(path.join(temp, 'qings-project-identity-'))
  const events = [], handlers = new Map()
  const event = { sender: { isDestroyed: () => false, send: (channel, payload) => events.push({ channel, payload }) } }
  globalThis.identityVerification = { handlers, sandbox, destination: null }
  try {
    const production = await loadPiFixture([
      "export { getProjectVfs } from './src/main/project/project-vfs'",
      "export { beginTurnChanges } from './src/main/project/turn-change-store'",
      "export { requireOpenedProjectPath } from './src/main/desktop/project-context'",
      "export { ConversationSession } from './src/main/llm/conversation/conversation-session'",
      "import { registerChatHandlers } from './src/main/ipc/chat'",
      "import { registerProjectHandlers } from './src/main/ipc/project'",
      "import { registerFileHandlers } from './src/main/ipc/files'",
      "import { registerManuscriptHandlers } from './src/main/ipc/manuscripts'",
      "import { registerSkillHandlers } from './src/main/ipc/skills'",
      "import { registerSessionHandlers } from './src/main/ipc/sessions'",
      "registerProjectHandlers(); registerChatHandlers(); registerFileHandlers(); registerManuscriptHandlers(); registerSkillHandlers(); registerSessionHandlers()",
    ].join('\n'), 'project-identity', {
      electron: [
        'export const app = { getPath: () => globalThis.identityVerification.sandbox, getAppPath: () => process.cwd() };',
        'export const dialog = { showSaveDialog: () => globalThis.identityVerification.destination };',
        'export const shell = { showItemInFolder: filename => { globalThis.identityVerification.revealed = filename } }; export const safeStorage = {}; export const net = {}; export const utilityProcess = {};',
      ].join('\n'),
      '../desktop/window': 'export const handleTrustedIpc = (channel, handler) => globalThis.identityVerification.handlers.set(channel, handler); export const completeWindowClose = () => {};',
      '../models/model-resolver': 'export const resolveClientConfig = () => globalThis.identityVerification.resolveModel()',
    })
    const invoke = async (channel, ...args) => handlers.get(channel)(event, ...args)
    const first = path.join(sandbox, 'book-a'), second = path.join(sandbox, 'book-b'), external = path.join(sandbox, 'external')
    for (const root of [first, second, external]) fs.mkdirSync(root)
    for (const [channel, args] of [
      ['fs:getDirectoryTree', [first, '/fiction']], ['fs:listResourceDirectory', [first, '/']], ['fs:getDirectoryTree', [first, '/backstage']], ['skill:listManaged', [first]],
      ['manuscript:read', ['/fiction/chapter.md', first]], ['project:editMemory', [first, []]], ['skill:updateBundled', [first]],
      ['ai:turnChangeSummary', [first, 'turn-a']], ['ai:turnChangeFile', [first, 'turn-a', '/fiction/chapter.md']],
    ]) await assert.rejects(invoke(channel, ...args), /项目尚未打开/)
    assert.deepEqual(fs.readdirSync(first), [])

    const a = await invoke('project:setCurrentPath', first)
    assert.match(a, /^project_[a-f0-9-]{36}$/)
    assert.equal(await invoke('project:setCurrentPath', first), a)
    assert.equal(await invoke('project:setCurrentPath', a), a)
    assert.deepEqual(await invoke('fs:getDirectoryTree', a, '/fiction'), [])
    const roots = await invoke('fs:listResourceDirectory', a, '/')
    assert.deepEqual(roots.map(entry => entry.path).sort(), ['/backstage', '/fiction', '/memory', '/skill'])
    assert(roots.every(entry => entry.kind === 'directory' && entry.path === '/' + entry.name))
    await assert.rejects(invoke('fs:listResourceDirectory', a, '/fiction/../'), /虚拟路径/)
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNXsAAAAASUVORK5CYII='
    assert.equal(await invoke('project:readBackground', a), null)
    assert.equal((await invoke('project:writeBackground', a, image)).success, true)
    assert.equal(await invoke('project:readBackground', a), image)
    assert.equal((await invoke('project:clearBackground', a)).success, true)
    assert.equal(await invoke('project:readBackground', a), null)
    const redirectedBackground = path.join(first, 'background')
    fs.rmdirSync(redirectedBackground)
    fs.symlinkSync(external, redirectedBackground, 'junction')
    for (const [channel, args] of [['project:readBackground', [a]], ['project:writeBackground', [a, image]], ['project:clearBackground', [a]]]) {
      await assert.rejects(invoke(channel, ...args), /链接/)
    }
    assert.equal(fs.existsSync(path.join(external, 'bg.png')), false)
    fs.unlinkSync(redirectedBackground)

    const address = '/fiction/chapter.md'
    assert.equal((await invoke('fs:createFile', a, { dirPath: '/fiction', fileName: 'chapter.md' })).success, true)
    assert.equal((await invoke('fs:createDirectory', a, { dirPath: '/fiction', folderName: 'Volume One' })).success, true)
    assert.deepEqual(await invoke('fs:listResourceDirectory', a, '/fiction'), [
      { name: 'chapter.md', kind: 'file', path: '/fiction/chapter.md' },
      { name: 'Volume One', kind: 'directory', path: '/fiction/Volume One' },
    ])
    assert.deepEqual(await invoke('fs:listResourceDirectory', a, '/fiction/chapter.md'), [])
    assert.deepEqual(await invoke('fs:listResourceDirectory', a, '/fiction/Volume One'), [])
    assert.deepEqual(await invoke('fs:listResourceDirectory', a, '/fiction/missing'), [])
    assert.equal(fs.existsSync(path.join(first, 'vfs/fiction/Volume One', '.directory.md')), false)
    assert.equal(fs.existsSync(path.join(first, 'vfs/fiction/chapter.md')), false)
    const pool = await production.getProjectVfs(production.requireOpenedProjectPath(a))
    const prefix = '---\n# author comment\nrelated: /backstage/主线\n---\n'
    await pool.transaction(address, tx => tx.edit(address, prefix + 'A'))
    const initial = await invoke('manuscript:read', address, a)
    assert.equal(initial.resourceId, address)
    assert.equal(initial.content, 'A')
    assert.equal(Object.hasOwn(initial, 'related'), false)
    await invoke('manuscript:save', { rootPath: a, path: address, content: '正文A', digest: initial.digest })
    assert.equal(fs.readFileSync(path.join(first, 'vfs/fiction/chapter.md'), 'utf8'), prefix + '正文A')
    assert.equal(events.filter(item => item.payload.projectRef === a && item.payload.path === address).length, 2)
    await assert.rejects(invoke('manuscript:save', { rootPath: a, path: address, content: 'stale', digest: initial.digest }), /版本/)
    assert.equal(events.filter(item => item.payload.projectRef === a && item.payload.path === address).length, 2)
    const afterSave = await invoke('manuscript:read', address, a)
    const unchanged = await invoke('manuscript:read', address, a, afterSave.digest)
    assert.equal(unchanged.status, 'unchanged')
    assert.equal(unchanged.projectRef, a)
    assert.equal(unchanged.resourceId, address)
    assert.equal(Object.hasOwn(unchanged, 'content'), false)
    const missing = await invoke('manuscript:read', '/fiction/unlisted.md', a, afterSave.digest)
    assert.equal(missing.status, 'missing')
    await assert.rejects(invoke('manuscript:read', address, a, false), /版本/)
    await invoke('manuscript:save', { rootPath: a, path: address, content: afterSave.content, digest: afterSave.digest })
    assert.equal(events.filter(item => item.payload.projectRef === a && item.payload.path === address).length, 2, 'An unchanged save must not publish a change')
    assert.deepEqual(await invoke('fs:revealInExplorer', a, address), { success: true })
    assert.equal(globalThis.identityVerification.revealed, fs.realpathSync(path.join(first, 'vfs/fiction/chapter.md')))
    await assert.rejects(invoke('fs:revealInExplorer', a, path.join(first, 'vfs/fiction/chapter.md')), { code: 'INVALID_PATH' })

    const target = path.join(external, 'copy.md')
    globalThis.identityVerification.destination = { canceled: false, filePath: target }
    assert.equal(await invoke('manuscript:saveAs', 'exported input', a, address), true)
    assert.equal(fs.readFileSync(target, 'utf8'), prefix + 'exported input')
    assert.equal((await invoke('manuscript:read', address, a)).content, '正文A')
    assert.deepEqual(fs.readdirSync(external), ['copy.md'])
    globalThis.identityVerification.destination = { canceled: false, filePath: path.join(first, 'vfs/fiction/项目副本.md') }
    assert.equal(await invoke('manuscript:saveAs', 'managed copy', a, address), true)
    assert.equal((await invoke('manuscript:read', '/fiction/项目副本.md', a)).content, 'managed copy')
    assert.equal(events.at(-1).payload.resourceId, '/fiction/项目副本.md')
    globalThis.identityVerification.destination = { canceled: false, filePath: path.join(first, 'vfs/fiction/chapter.md') }
    await assert.rejects(invoke('manuscript:saveAs', 'unsafe replacement', a, address), /不同的另存位置/)
    globalThis.identityVerification.destination = { canceled: false, filePath: path.join(first, 'vfs/skill/external.md') }
    await assert.rejects(invoke('manuscript:saveAs', 'wrong mount', a, address), /当前分区内或项目目录外/)
    assert.equal(fs.existsSync(globalThis.identityVerification.destination.filePath), false)

    const renamedAddress = '/fiction/已改名.md'
    assert.equal((await invoke('fs:rename', a, { oldPath: '/fiction/项目副本.md', newName: '已改名.md' })).path, renamedAddress)
    assert.equal(events.at(-1).payload.previousPath, '/fiction/项目副本.md')
    assert.equal(events.at(-1).payload.path, renamedAddress)
    assert.equal((await invoke('manuscript:read', renamedAddress, a)).content, 'managed copy')

    const topic = '/memory/topic.md'
    const beforeMemory = events.length
    await invoke('project:editMemory', a, [{ path: topic, digest: null, content: '资料正文' }])
    const topicSnapshot = await invoke('manuscript:read', topic, a)
    assert.equal(topicSnapshot.content, '资料正文')
    assert.equal(topicSnapshot.revision, events.at(-1).payload.revision)
    assert.deepEqual(events.at(-1).payload.resourceIds, [topic])
    await assert.rejects(invoke('project:editMemory', a, [
      { path: topic, digest: topicSnapshot.digest, content: '回滚' },
      { path: topic, digest: 'stale', content: '过期修改' },
    ]), /版本/)
    assert.deepEqual(await invoke('manuscript:read', topic, a), topicSnapshot, 'A stale edit must roll back the full batch')
    assert.equal(events.length, beforeMemory + 1, 'Only the successful memory commit may publish a change')

    const captured = { path: address, before: prefix + 'A', after: prefix + '正文A' }
    const review = production.beginTurnChanges(production.requireOpenedProjectPath(a), 'turn-a')
    review.record([captured])
    review.finish('completed')
    assert.deepEqual(await invoke('ai:turnChangeSummary', a, 'turn-a'), {
      id: 'turn-a', status: 'completed', files: [{ path: address, displayPath: address, kind: 'modified' }],
    })
    const oldRoot = production.requireOpenedProjectPath(a)
    const firstSession = await production.ConversationSession.open(oldRoot, 'switch-session')
    firstSession.manager.appendMessage(await firstSession.start('native-round', { content: '作品 A 的检查记录' }, undefined, '检查记录'))
    firstSession.finish('completed')
    const originalSession = await invoke('chat:loadSession', a, firstSession.id)
    const pendingHits = invoke('chat:searchMessages', a, '检查记录')
    const otherWindow = handlers.get('chat:searchMessages')({ sender: {} }, a, '检查记录')
    assert.deepEqual(await invoke('chat:searchMessages', a, ''), [])
    assert.deepEqual(await pendingHits, [], 'Clearing the search must cancel this window’s pending read')
    assert.equal((await otherWindow)[0]?.sessionId, firstSession.id, 'Cancellation must not affect another window')
    const superseded = invoke('chat:searchMessages', a, '检查记录')
    assert.equal((await invoke('chat:searchMessages', a, '作品 A'))[0]?.sessionId, firstSession.id)
    assert.deepEqual(await superseded, [], 'A new query must cancel the previous search')
    const ready = Promise.withResolvers()
    const modelGate = Promise.withResolvers()
    globalThis.identityVerification.resolveModel = () => { ready.resolve(); return modelGate.promise }
    const preparing = invoke('ai:chat', { projectPath: a, sessionId: 'preparing', requestId: 'preparing', userMessageId: 'preparing',
      provider: 'fixture', model: 'fixture', input: { content: '准备阶段' }, stream: true })
    await Promise.race([ready.promise, preparing.then(result => { throw new Error('Chat bypassed the preparation gate: ' + JSON.stringify(result)) })])
    const b = await invoke('project:setCurrentPath', second)
    assert.notEqual(a, b)
    assert.equal(await invoke('ai:turnChangeSummary', b, 'turn-a'), null)
    await assert.rejects(invoke('ai:turnChangeFile', b, 'turn-a', address), /改动文件不存在/)
    await assert.rejects(invoke('manuscript:read', address, b), /未声明/)
    await assert.rejects(invoke('project:release', b), /当前项目/)
    try {
      await assert.rejects(invoke('project:release', a), /请先停止此项目的生成任务/)
      await assert.rejects(invoke('project:clearCacheData', a), /请先停止此项目的生成任务/)
      assert(fs.existsSync(path.join(first, 'vfs/fiction/项目副本.md')))
    }
    finally {
      const stopping = invoke('ai:chat:abort', 'preparing')
      modelGate.reject(new Error('Fixture stopped before the model request'))
      await stopping
      assert.equal((await preparing).stream, false)
    }
    const secondRoot = production.requireOpenedProjectPath(b)
    const secondSession = await production.ConversationSession.open(secondRoot, firstSession.id)
    const releasing = invoke('project:release', a)
    const duplicateRelease = invoke('project:release', a)
    await assert.rejects(invoke('chat:loadSession', a, firstSession.id), /项目正在释放/)
    await Promise.all([releasing, duplicateRelease])
    assert.equal(await production.ConversationSession.open(secondRoot, firstSession.id), secondSession)
    await assert.rejects(invoke('fs:getDirectoryTree', a, '/fiction'), /项目尚未打开/)
    await assert.rejects(invoke('fs:listResourceDirectory', a, '/'), /项目尚未打开/)
    await assert.rejects(invoke('ai:turnChangeFile', a, 'turn-a', address), /项目尚未打开/)
    await assert.rejects(invoke('project:clearCacheData', a), /项目尚未打开/)
    const reopened = await invoke('project:setCurrentPath', first)
    assert.notEqual(reopened, a)
    const reopenedSession = await production.ConversationSession.open(oldRoot, firstSession.id)
    assert.notEqual(reopenedSession, firstSession, 'Closed project retained its session owner')
    assert.deepEqual(await invoke('chat:loadSession', reopened, reopenedSession.id), originalSession)
    const snapshot = await invoke('manuscript:read', address, reopened)
    assert.equal(snapshot.content, '正文A')
    assert.equal(snapshot.resourceId, initial.resourceId)
    assert.equal(snapshot.projectRef, reopened)
    assert.equal(snapshot.revision, 0, 'A reopened project must start a fresh notification sequence')
    await assert.rejects(invoke('manuscript:read', address, a), /项目尚未打开/)
    assert.deepEqual(await invoke('ai:turnChangeFile', reopened, 'turn-a', address), captured)
    await invoke('manuscript:saveDraft', { rootPath: reopened, path: address, draft: { content: '恢复稿', digest: snapshot.digest, baseline: '旧基线' } })
    await invoke('manuscript:saveDraft', { rootPath: reopened, path: address, draft: { content: '恢复稿', digest: snapshot.digest, baseline: '当前基线' } })
    const otherProjectOrphan = path.join(second, 'vfs/unlisted.md')
    fs.writeFileSync(otherProjectOrphan, 'untouched')
    assert.deepEqual(await invoke('project:clearCacheData', reopened), { removed: 1, removedHistories: 1, removedResources: 1 })
    assert.equal(fs.existsSync(path.join(first, 'vfs/fiction/项目副本.md')), false)
    assert.equal((await invoke('manuscript:read', renamedAddress, reopened)).content, 'managed copy')
    assert.equal(fs.readFileSync(otherProjectOrphan, 'utf8'), 'untouched')
    assert.equal(events.at(-1).payload.projectRef, reopened)
    assert.equal(events.at(-1).payload.resourceId, 'turn-change-history')
    assert.equal(await invoke('ai:turnChangeSummary', reopened, 'turn-a'), null)
    const draft = await invoke('manuscript:readDraft', address, reopened)
    assert.equal(draft.content, '恢复稿')
    assert.equal(draft.baseline, '当前基线')
    assert.deepEqual(await invoke('chat:loadSession', reopened, reopenedSession.id), originalSession)
    console.log('Verified project IPC, mount revocation, active-chat guards, native session reopening, resource isolation, authorized saves and cache cleanup.')
  } finally {
    delete globalThis.identityVerification
    assert.equal(path.dirname(path.resolve(sandbox)), path.resolve(temp))
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
