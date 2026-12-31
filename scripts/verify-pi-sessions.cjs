const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')
const entry = "export { ConversationSession } from './src/main/llm/conversation/conversation-session'; export { listChatSessions, searchChatMessages } from './src/main/sessions/chat-session-store'; export { projectContextUsage } from './src/main/sessions/pi-context-usage';"
async function main() {
  const runtime = await loadPiFixture(entry, 'sessions')
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow=128000
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'qings-native-sessions-'))
  const other=fs.mkdtempSync(path.join(os.tmpdir(),'qings-native-other-'))
  let owner
  const turn=async (session,id,text)=>{
    const input=await session.start('run-'+id,{content:id})
    await assert.rejects(session.start('duplicate',{content:id}),/正在运行/)
    await assert.rejects(session.fork(id),/先停止/)
    const model = await projectModelFixture(fixture.descriptor, () => fixture.stream(fixture.assistant(text, {
      content: [{ type: 'text', text, textSignature: 'native-signature' }],
      usage: { ...fixture.usage, cost: { input: 0.1, output: 0.2, cacheRead: 0.3, cacheWrite: 0.4, total: 1 } },
    })))
    const prompt = await session.resolvePrompt(async () => ({ text: 'Novel system', skills: [] }))
    let tokens
    await session.runTurn({ model, prompt, input, tools: [], onChunk: chunk => {
      if (chunk.type === 'context_usage') tokens = chunk.contextTokens
    } })
    session.finish('completed')
    return tokens
  }
  try {
    const { SessionManager, estimateTokens, createAgentSession, SettingsManager, DefaultResourceLoader } = await import('@earendil-works/pi-coding-agent')
    const contextTokens = async manager => (await runtime.projectContextUsage(manager)).contextTokens
    const contextBreakdown = async manager => (await runtime.projectContextUsage(manager)).contextBreakdown
    const promptMetrics = SessionManager.inMemory(root)
    assert.equal(await contextBreakdown(promptMetrics), undefined, 'Missing system state must remain unknown')
    const tool = { name: 'read', description: 'Read a resource', parameters: { type: 'object', properties: { path: { type: 'string' } } } }
    const promptLeaf = promptMetrics.appendMessage({ role: 'system', content: 'base', sections: { preamble: 'root'.repeat(10), skills: 'catalog'.repeat(4) }, toolsAdded: [tool], timestamp: 1 })
    const initialBreakdown = await contextBreakdown(promptMetrics)
    assert.deepEqual(initialBreakdown, { source: 'estimate', systemPrompt: 19, toolDefinitions: Math.ceil(JSON.stringify([tool]).length / 4) })
    promptMetrics.appendMessage({ role: 'toolResult', toolCallId: 'read-skill', toolName: 'read', content: [{ type: 'text', text: 'Skill body'.repeat(1000) }], isError: false, timestamp: 2 })
    assert.deepEqual(await contextBreakdown(promptMetrics), initialBreakdown, 'Loaded Skill body was miscounted as catalog description')
    promptMetrics.appendMessage({ role: 'system', content: '', sections: { preamble: 'next', skills: null }, toolsRemoved: [{ name: 'read' }], timestamp: 3 })
    assert.deepEqual(await contextBreakdown(promptMetrics), { source: 'estimate', systemPrompt: 3, toolDefinitions: 0 }, 'Prompt replacement, removed skills or tools retained stale estimates')
    promptMetrics.branch(promptLeaf)
    assert.deepEqual(await contextBreakdown(promptMetrics), initialBreakdown, 'Inactive branch changed prompt estimates')
    const metrics = SessionManager.inMemory(root)
    assert.equal(await contextTokens(metrics), null)
    metrics.appendMessage({ role: 'user', content: '第一条', timestamp: 1 })
    const firstLeaf = metrics.appendMessage(fixture.assistant('第一版', { usage: { ...fixture.usage, input: 300, output: 100, cacheRead: 100, totalTokens: 500 } }))
    assert.equal(await contextTokens(metrics), 500, 'Context omitted cached tokens')
    assert.equal((await runtime.projectContextUsage(metrics)).lastInputTokens, 400, 'Last request must include cached input and exclude output')
    metrics.appendUsage('conversation:subagent', 'fixture', 'fixture', { ...fixture.usage, input: 90000, totalTokens: 90002 })
    assert.equal(await contextTokens(metrics), 500, 'Child consumption inflated parent context')
    const trailing = { role: 'user', content: '补充剧情。'.repeat(300), timestamp: 2 }
    metrics.appendMessage(trailing)
    assert.equal(await contextTokens(metrics), 500 + estimateTokens(trailing), 'Trailing context was omitted')
    metrics.appendMessage(fixture.assistant('第二版', { usage: { ...fixture.usage, input: 1400, totalTokens: 1402 } }))
    assert.equal(await contextTokens(metrics), 1402)
    metrics.branch(firstLeaf)
    assert.equal(await contextTokens(metrics), 500, 'Inactive branch remained in current context')
    assert.deepEqual(await runtime.searchChatMessages(root, 'missing'), [])
    const searchable = await runtime.ConversationSession.open(root, 'search-test')
    const journal = searchable.manager
    journal.appendCustomEntry('qings.input', { sourceText: 'AuthorText' })
    const parent = journal.appendMessage({ role: 'user', content: 'hidden-context', timestamp: 1 })
    journal.appendMessage(fixture.assistant('hidden-branch'))
    journal.branch(parent)
    journal.appendMessage(fixture.assistant('', { content: [
      { type: 'thinking', thinking: 'hidden-thinking' },
      { type: 'toolCall', name: 'hidden-tool', arguments: { query: 'hidden-arg' }, id: 'call' },
      { type: 'text', text: '前'.repeat(80) + '可见回复[a]' + '后'.repeat(80) },
    ] }))
    journal.appendMessage({ role: 'toolResult', toolCallId: 'call', toolName: 'read',
      content: [{ type: 'text', text: 'hidden-result' }], isError: false, timestamp: 2 })
    const search = new AbortController()
    const pendingSearch = runtime.searchChatMessages(root, 'authortext', search.signal)
    search.abort()
    assert.deepEqual(await pendingSearch, [], 'Cancelled search must not publish stale hits')
    assert.deepEqual(await runtime.searchChatMessages(root, ' authortext '), [
      { sessionId: 'search-test', messageId: parent, role: 'user', excerpt: 'AuthorText' },
    ])
    const reply = (await searchable.load()).messages.find(message => message.role === 'assistant')
    assert.deepEqual(await runtime.searchChatMessages(root, '可见回复[A]'), [
      { sessionId: 'search-test', messageId: reply.id, role: 'assistant', excerpt: '…' + '前'.repeat(16) + '可见回复[a]' + '后'.repeat(32) + '…' },
    ])
    assert.deepEqual(await runtime.searchChatMessages(root, 'hidden-'), [])
    await searchable.delete()
    owner=await runtime.ConversationSession.open(root,'native-test')
    await assert.rejects(owner.start('forged-snapshot', { content: 'x' }, { snapshot: { messages: [] } }))
    await turn(owner,'u1','第一版')
    const liveContextTokens = await turn(owner,'u2','继续讨论')
    assert.equal(owner.manager.buildSessionContext().messages.filter(m=>m.role==='user').length,2)
    const count=owner.manager.getEntries().length
    const getTree = owner.manager.getTree
    let treesRead = 0
    owner.manager.getTree = () => { treesRead++; return getTree.call(owner.manager) }
    let display=await owner.load()
    owner.manager.getTree = getTree
    assert.equal(treesRead, 0, 'Single-branch load built a version tree')
    assert.equal(display.messages.some(message => message.versions), false)
    assert.equal(Object.hasOwn(display.messages[0], 'runtimeEntries'), false)
    display.usage={prompt_tokens:0,completion_tokens:0,total_tokens:0}
    assert.equal((await owner.load()).usage.usage.totalTokens,24)
    assert.equal(JSON.stringify(owner.manager.buildSessionContext().messages).includes('forged'),false)
    await assert.rejects(owner.fork('unknown'),/未找到分支起点/)
    await assert.rejects(owner.select('unknown'),/分支不存在/)
    const originalLeaf = owner.manager.getLeafId()
    const point = display.messages.find(message => message.role === 'assistant').branchPointId
    await assert.rejects(owner.branchSession('unknown'))
    const branch = await owner.branchSession(point)
    assert.notEqual(branch.id, owner.id)
    assert.equal(owner.manager.getLeafId(), originalLeaf)
    assert.deepEqual(branch.messages.map(message => message.content), ['u1', '第一版'])
    assert.ok((await runtime.listChatSessions(root)).some(item => item.id === branch.id && item.title.startsWith('分支')))
    const child = await runtime.ConversationSession.open(root, branch.id)
    await turn(child, 'independent', '独立结局')
    assert.equal((await owner.load()).messages.at(-1).content, '继续讨论')
    await child.delete()
    assert.equal((await owner.load()).messages.length, 4)
    const nativeUser = text => owner.manager.getEntries().find(e => e.type === 'message' && e.message.role === 'user' && e.message.content.some(b => b.type === 'text' && b.text === text)).id
    const alternative=await owner.fork(nativeUser('u2'))
    assert.equal(alternative.messages.filter(m=>m.role==='user').length,1)
    assert.equal(owner.manager.buildSessionContext().messages.filter(m=>m.role==='user').length,1)
    await turn(owner,'u2-v2','第二版')
    const alternativeLeaf = owner.manager.getLeafId()
    assert.equal((await owner.load()).messages.find(m => m.id === nativeUser('u2-v2')).versions.current,2)
    const chapter = path.join(root, 'vfs/fiction/chapter.md')
    fs.mkdirSync(path.dirname(chapter), { recursive: true })
    fs.writeFileSync(chapter, '当前文稿')
    await owner.select(originalLeaf)
    await assert.rejects(owner.branchSession(alternativeLeaf), /已完成的回复/)
    assert.equal((await owner.load()).messages.at(-1).content,'继续讨论')
    assert.equal(fs.readFileSync(chapter, 'utf8'), '当前文稿')
    assert.equal((await owner.load()).usage.usage.totalTokens,36)
    // A fresh module and the actual Pi JSONL file restore the selected tree leaf and versions.
    const recovered=await loadPiFixture(entry,'sessions-reopen')
    const reopened=await recovered.ConversationSession.open(root,'native-test')
    assert.equal((await reopened.load()).contextTokens, liveContextTokens, 'Reopened context differs from the streamed native runtime')
    assert.deepEqual((await reopened.load()).contextBreakdown, (await owner.load()).contextBreakdown, 'Reopened prompt estimates differ from the live branch')
    assert.ok((await reopened.load()).contextBreakdown.systemPrompt > 0)
    assert.notEqual((await reopened.load()).contextTokens, (await reopened.load()).usage.usage.totalTokens, 'Context was derived from cumulative consumption')
    assert.equal((await reopened.load()).messages.at(-1).content,'继续讨论')
    const restoredAssistant = reopened.manager.getBranch().findLast(e => e.type === 'message' && e.message.role === 'assistant').message
    assert.equal(restoredAssistant.content[0].textSignature, 'native-signature')
    assert.deepEqual(restoredAssistant.usage.cost, { input: 0.1, output: 0.2, cacheRead: 0.3, cacheWrite: 0.4, total: 1 })
    await reopened.select(alternativeLeaf)
    assert.equal((await reopened.load()).messages.at(-1).content,'第二版')
    assert.equal((await reopened.load()).messages.find(m => m.role === 'user' && m.content === 'u2-v2').versions.branchIds.length,2)
    await reopened.fork(nativeUser('u1'))
    await turn(reopened,'u1-v2','更早的替代讨论')
    const versions=(await reopened.load()).messages.find(m => m.role === 'user' && m.content === 'u1-v2').versions
    assert.equal(versions.branchIds.length,2,'Later branches inflated an earlier version count')
    await reopened.select(versions.branchIds[0])
    assert.equal((await reopened.load()).messages.at(-1).content,'第二版','Earlier version lost its latest continuation')
    const isolated=await recovered.ConversationSession.open(other,'native-test')
    assert.equal(isolated.manager.buildSessionContext().messages.length,0)
    assert.notEqual(owner.cacheId(),isolated.cacheId())
    assert.ok(owner.manager.getEntries().length>count)
    assert.ok((await runtime.listChatSessions(root)).some(s => s.id === 'native-test'))
    assert.ok(owner.manager.getEntries().every(e => e.type !== 'custom' || !['qings.view', 'qings.user', 'qings.version'].includes(e.customType)))
    assert.equal(fs.existsSync(path.join(root, 'chat/runtime')), false)
    assert.equal(fs.readdirSync(path.join(root, 'pi/sessions')).every(f => f.endsWith('.jsonl')), true)
    assert.equal((await owner.load()).messages.some(m => m.role === 'user' && m.id === 'u1'), false, 'UI IDs replaced native entry IDs')
    await reopened.setTitle('😀'.repeat(20))
    await assert.rejects(reopened.setTitle('会'.repeat(21)), /不能超过 20 个字符/)
    assert.equal((await runtime.listChatSessions(root)).find(s => s.id === 'native-test').title, '😀'.repeat(20))
    const legacyDirectory = path.join(root, 'chat')
    fs.mkdirSync(legacyDirectory, { recursive: true })
    fs.writeFileSync(path.join(legacyDirectory, 'old.json'), JSON.stringify({ id: 'old', title: '旧聊天' }))
    assert.equal((await runtime.listChatSessions(root)).some(s => s.id === 'old'), false)
    assert.equal(typeof reopened.saveDisplay, 'undefined', 'Display write-back API survived')
    const parallelOwner = await recovered.ConversationSession.open(root, 'another-session')
    await turn(parallelOwner, 'isolated-user', '独立讨论')
    assert.equal(reopened.manager.buildSessionContext().messages.some(m => JSON.stringify(m).includes('独立讨论')), false)
    assert.equal((await parallelOwner.load()).usage.usage.totalTokens, 12)
    parallelOwner.manager.appendMessage({ role: 'user', content: '尚未完成', timestamp: Date.now() })
    const interrupted = await loadPiFixture(entry, 'sessions-interrupted')
    const interruptedOwner = await interrupted.ConversationSession.open(root, 'another-session')
    assert.equal((await interruptedOwner.load()).runStatus, 'interrupted')
    await interruptedOwner.delete()
    assert.equal((await runtime.listChatSessions(root)).some(s => s.id === 'another-session'), false)
    assert.equal(fs.existsSync(path.join(legacyDirectory, 'old.json')), true)
    // Real SDK compaction preserves the full original tree and switches only resolved context.
    await owner.select(originalLeaf)
    for(let i=0;i<5;i++) await turn(owner,'long-'+i,'正文来源 chapter.md；备选结局未确认。'.repeat(900))
    const originalEntries=owner.manager.getEntries().filter(e=>e.type==='message').map(e=>e.id)
    const manualModel = await projectModelFixture(fixture.descriptor, () => fixture.stream(fixture.assistant('保留正文事实和作者已确认的决定。')))
    const settingsManager = SettingsManager.inMemory()
    const resourceLoader = new DefaultResourceLoader({ cwd: root, agentDir: root, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true })
    await resourceLoader.reload()
    const { session: manual } = await createAgentSession({ cwd: root, agentDir: root, sessionManager: owner.manager,
      model: manualModel.model, modelRuntime: manualModel.runtime, settingsManager, resourceLoader, tools: [] })
    try { await manual.compact('保留小说正文事实、作者决定与备选提案的区别。') }
    finally { manual.dispose() }
    assert.equal((await owner.load()).contextTokens, null, 'Pre-compaction usage survived compaction')
    const compactRecovery=await loadPiFixture(entry,'sessions-compacted-reopen')
    const compactReopened=await compactRecovery.ConversationSession.open(root,'native-test')
    assert.equal((await compactReopened.load()).contextTokens, null, 'Reopened compaction lost its unknown state')
    assert.deepEqual((await compactReopened.load()).contextBreakdown, (await owner.load()).contextBreakdown, 'Compaction recovery changed prompt estimates')
    assert.ok(owner.manager.getEntries().some(e=>e.type==='compaction'))
    assert.deepEqual(owner.manager.getEntries().filter(e=>e.type==='message').map(e=>e.id),originalEntries)
    assert.ok(owner.manager.buildSessionContext().messages.some(m=>m.role==='compactionSummary'))
    // Native auto compaction uses the summary lane (no caching), then completes the next turn.
    const compactOwner=await runtime.ConversationSession.open(root,'auto-compact')
    const model={...fixture.descriptor,contextWindow:4000,maxTokens:1000}
    let compactCalls=0,rootCalls=0
    const transport={model,stream(context,options){
      if(options.cacheRetention==='none'){compactCalls++;return fixture.stream(fixture.assistant('已整理历史，正文来源 chapter.md；备选未确认。'))}
      rootCalls++
      return fixture.stream(fixture.assistant('小说讨论。'.repeat(1500),{usage:{...fixture.usage,input:3400,totalTokens:3402}}))
    }}
    const compactModel = await projectModelFixture(transport.model, transport.stream)
    const compactChunks = []
    for(let i=0;i<2;i++){
      const input=await compactOwner.start('auto-run-'+i,{content:'保留章节证据。'.repeat(1000)})
      await compactOwner.runTurn({ model: compactModel, prompt: { text: 'Novel system', skills: [] }, projectMemory: '',
        input, tools: [], onChunk: chunk => compactChunks.push(chunk) })
      compactOwner.finish('completed')
    }
    assert.equal(rootCalls,2);assert.ok(compactCalls>0)
    assert.ok(compactOwner.manager.getEntries().some(e=>e.type==='compaction'))
    const compacted = await compactOwner.load()
    assert.ok(compacted.usage.stages.find(item => item.stage === 'conversation:compaction'))
    const compactionStarted = compactChunks.findIndex(chunk => chunk.type === 'session_event' && chunk.event.type === 'compaction_start')
    assert.ok(compactionStarted >= 0)
    assert.equal(compactChunks.slice(compactionStarted + 1).find(chunk => chunk.type === 'context_usage').contextTokens, null)
    const latestMetrics = compactChunks.findLast(chunk => chunk.type === 'context_usage')
    assert.equal(latestMetrics.contextTokens, compacted.contextTokens)
    assert.deepEqual(latestMetrics.contextBreakdown, compacted.contextBreakdown)
    await owner.select(alternativeLeaf)
    assert.equal((await owner.load()).messages.at(-1).content,'第二版')
    console.log('Verified native Pi sessions: persistence, project isolation, branch navigation/restart, immutable model history, cumulative usage and SDK manual/automatic compaction.')
  }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(other,{recursive:true,force:true})}
}
main().catch(error=>{console.error(error);process.exitCode=1})
