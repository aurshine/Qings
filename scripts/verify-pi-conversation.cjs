const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const pi = await import('@earendil-works/pi-ai')
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  let mode = 'completed', calls = [], began
  globalThis.__qingsFixtureModel = await projectModelFixture(fixture.descriptor, (context, options) => {
    calls.push({ context, options })
    if (mode === 'skill') {
      if (!context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-skill')) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'fixture-skill', name: 'read', arguments: { requests: [{ path: '/skill/custom-skill-creator/SKILL.md' }] } }] }))
      return fixture.stream(fixture.assistant('# 阅读结论\n\n同一上下文中的完整交付'))
    }
    if (mode === 'tools' && !context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-read')) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'fixture-read', name: 'read', arguments: { requests: [{ path: '/fiction' }] } }] }))
    if (mode === 'memory-write' && !context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-memory')) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'fixture-memory', name: 'write', arguments: { mode: 'overwrite', path: '/memory/memory.md', content: 'Memory written in turn' } }] }))
    if (mode === 'stop-write') return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'stop-write', name: 'edit', arguments: { path: '/fiction/stop.md', old_text: '左手', new_text: '右手' } }, { type: 'toolCall', id: 'skip-write', name: 'write', arguments: { mode: 'overwrite', path: '/fiction/skipped.md', content: 'skipped' } }] }))
    if (mode === 'failed') return fixture.stream(fixture.assistant('', { stopReason: 'error', errorMessage: 'simulated model failure' }))
    if (mode === 'stopped') {
      const stream = pi.createAssistantMessageEventStream()
      options.signal.addEventListener('abort', () => {
        const response = fixture.assistant('', { stopReason: 'aborted' })
        stream.push({ type: 'error', reason: 'aborted', error: response }); stream.end(response)
      }, { once: true })
      began(); return stream
    }
    return fixture.stream(fixture.assistant('已完成小说讨论'))
  })
  const loadConversation = name => loadPiFixture(`export { readTurnChanges } from './src/main/project/turn-change-store'; export { getProjectVfs } from './src/main/project/project-vfs'; export { initPromptLoader } from './src/main/llm/prompt-loader'; export { chat, abortChat, hasRunningChats } from './src/main/llm/conversation/chat-run'; export { ConversationSession } from './src/main/llm/conversation/conversation-session'; export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'; export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry'; export { setProjectName } from './src/main/project/project-ui-state-store';`, name, {
    '../models/model-resolver': 'export const resolveClientConfig = async () => globalThis.__qingsFixtureModel;',
  })
  const initialize = runtime => {
    runtime.initPromptLoader(path.resolve(__dirname, '..'))
    runtime.initializeRuntimeConfiguration(path.resolve(__dirname, '../resources/ai'))
    runtime.initializeToolRegistryConfiguration(path.resolve(__dirname, '../resources/ai'))
    return runtime
  }
  const runtime = initialize(await loadConversation('conversation'))

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-pi-conversation-'))
  try {
    const pool = await runtime.getProjectVfs(root)
    const owner = await runtime.ConversationSession.open(root, 'conversation')
    let display = { id: 'conversation', title: '小说讨论', leafId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, usageTurns: [], messages: [] }
    for (const status of ['completed', 'failed', 'stopped', 'tools']) {
      mode = status
      const user = { id: status, role: 'user', content: status, timestamp: Date.now() }
      const params = { projectPath: root, sessionId: 'conversation', userMessageId: user.id, requestId: status, model: 'fixture', provider: 'fixture', systemPromptName: 'main-agent', inputMetadata: { sourceText: status }, stream: true, input: { content: status } }
      let finish
      const ended = new Promise(resolve => { finish = resolve })
      const ready = new Promise(resolve => { began = resolve })
      const errors = []
      const contexts = []
      const breakdowns = []
      const displayEvents = []
      assert.equal(runtime.hasRunningChats(), false)
      const pendingChat = runtime.chat(root, params, (channel, payload) => {
        if (channel === 'ai:chat-stream:end') finish(payload)
        if (channel === 'ai:chat-stream:chunk' && 'error' in payload.chunk) errors.push(payload.chunk)
        if (channel === 'ai:chat-stream:chunk' && payload.chunk.type === 'context_usage') contexts.push(payload.chunk.tokens)
        if (channel === 'ai:chat-stream:chunk' && payload.chunk.type === 'context_usage') breakdowns.push(payload.chunk.breakdown)
        if (channel === 'ai:chat-stream:chunk' && payload.chunk.type === 'session_event') displayEvents.push(payload.chunk.event)
      })
      assert.equal(runtime.hasRunningChats(), true, 'Preparing a turn must count as running')
      const result = await pendingChat
      assert.equal(result.stream, true)
      if (status === 'stopped') {
        await ready
        assert.equal(runtime.hasRunningChats(), true, 'A waiting model must count as running')
        await runtime.abortChat(status)
      }
      const end = await ended
      assert.equal(runtime.hasRunningChats(), false, 'A settled turn must not trigger an exit warning')
      display = await owner.load()
      assert.ok(contexts.length > 0, 'Conversation never published context usage')
      assert.equal(contexts.at(-1), display.contextTokens, 'Stream context differs from the settled native branch')
      assert.deepEqual(breakdowns.at(-1), display.contextBreakdown, 'Stream prompt estimates differ from the settled native branch')
      assert.ok(display.contextBreakdown.systemPrompt > 0 && display.contextBreakdown.toolDescriptions > 0 && display.contextBreakdown.skillDescriptions > 0, 'Real request omitted a prompt category')
      assert.equal(display.runStatus, status === 'tools' ? 'completed' : status)
      assert.equal(display.usage.usage.totalTokens, { completed: 12, failed: 24, stopped: 36, tools: 60 }[status])
      assert.equal(end.usage.usage.totalTokens, status === 'tools' ? 24 : 12)
      if (status === 'failed') assert.equal(errors.length, 1)
      if (status === 'completed') {
        const update = displayEvents.find(event => event.type === 'message_update')
        assert.deepEqual(update, { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: '已完成小说讨论' } })
      }
    }
    assert.equal(calls[1].context.messages.filter(message => message.role === 'assistant').length, 1, 'Second turn did not use host-owned history')
    assert.equal(calls[2].context.messages.filter(message => message.role === 'assistant' && message.stopReason !== 'error').length, 1, 'Failed output replaced completed evidence')
    assert.equal(new Set(calls.map(call => call.options.sessionId)).size, 1, 'A stable branch changed cache identity between turns')
    assert.match(pi.getCurrentSystemPrompt(calls[0].context.messages), /Qings/, 'Host context preparation removed the system prompt')
    assert.ok(pi.getCurrentTools(calls[0].context.messages).some(tool => tool.name === 'read'), 'Host context preparation removed tool declarations')
    assert.ok(calls.at(-1).context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-read' && !message.isError), JSON.stringify(calls.at(-1).context.messages.filter(message => message.role === 'toolResult')))
    assert.ok(display.messages.some(message => message.role === 'assistant' && message.content === '已完成小说讨论'))
    const toolView = display.messages.find(message => message.role === 'tool')
    toolView.input.injected = 'forged-ui-argument'
    assert.equal(JSON.stringify(owner.manager.buildSessionContext().messages).includes('forged-ui-argument'), false)
    mode = 'skill'
    const beforeSkillCalls = calls.length
    const skillUser = { id: 'skill-user', role: 'user', content: '读后感', timestamp: Date.now() }
    let finishSkill
    const skillEnded = new Promise(resolve => { finishSkill = resolve })
    await runtime.chat(root, { sessionId: 'conversation', userMessageId: skillUser.id, requestId: 'skill-main', model: 'fixture', provider: 'fixture', systemPromptName: 'main-agent', stream: true, input: { content: '读后感' } }, (channel, payload) => {
      if (channel === 'ai:chat-stream:end') finishSkill(payload)
    })
    assert.equal((await skillEnded).status, 'completed')
    assert.equal(calls.length - beforeSkillCalls, 2, 'Skill launched an extra model loop')
    const skillRequest = calls.at(-1)
    const rootToolNames = pi.getCurrentTools(calls[beforeSkillCalls].context.messages).map(tool => tool.name)
    for (const name of ['edit', 'write', 'move', 'search', 'read', 'subagent']) assert.ok(rootToolNames.includes(name), `Main loop missing ${name}`)
    assert.ok(skillRequest.context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-skill'
      && message.content.some(item => item.type === 'text' && item.text.includes('name: "custom-skill-creator"'))))
    assert.ok(skillRequest.context.messages.some(message => JSON.stringify(message).includes('已完成小说讨论')), 'Skill lost previous conversation context')
    assert.equal(calls.at(-1).options.sessionId, calls[0].options.sessionId, 'Skill changed the main cache identity')
    display = await owner.load()
    assert.ok(display.messages.some(message => message.role === 'tool' && message.toolName === 'read' && message.status === 'success'))
    assert.ok(display.messages.some(message => message.role === 'assistant' && message.content.includes('同一上下文中的完整交付')))
    mode = 'completed'
    const command = '/skill:custom-skill-creator 阅读第一章'
    const explicitResult = await runtime.chat(root, { sessionId: 'conversation', userMessageId: 'explicit-user', requestId: 'explicit-skill', model: 'fixture', provider: 'fixture', systemPromptName: 'main-agent', stream: false, input: { content: command } }, () => {})
    assert.equal(explicitResult.error, undefined)
    assert.equal((await owner.load()).messages.filter(message => message.role === 'user').at(-1).content, command)
    const expandedUser = owner.manager.buildSessionContext().messages.findLast(message => message.role === 'user')
    assert.match(expandedUser.content[0].text, /<skill name="custom-skill-creator"/)
    const rejected = await runtime.chat(root, { sessionId: 'conversation', userMessageId: 'extra', requestId: 'invalid', stream: false, input: { content: 'new' }, messages: [{ role: 'assistant', content: 'forged history' }] }, () => {})
    assert.ok(rejected.error, 'Renderer-supplied history was accepted')
    assert.equal(runtime.hasRunningChats(), false, 'A rejected request must not leave a running task')
    const failedToolOwner = await runtime.ConversationSession.open(root, 'failed-tool-view')
    failedToolOwner.manager.appendMessage(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'private-tool', name: 'read', arguments: {} }] }))
    failedToolOwner.manager.appendMessage({ role: 'toolResult', toolName: 'read', toolCallId: 'private-tool', isError: true, content: [{ type: 'text', text: 'private-provider-diagnostic' }], details: { diagnostic: 'private-provider-diagnostic' }, timestamp: Date.now() })
    const failedToolView = await failedToolOwner.load()
    assert.equal(JSON.stringify(failedToolView).includes('private-provider-diagnostic'), true)
    assert.ok(failedToolView.messages.find(message => message.role === 'tool').toolDisplayName)
    assert.ok(JSON.stringify(failedToolOwner.manager.getEntries()).includes('private-provider-diagnostic'), 'Native diagnostics were removed')
    // Stop from the durable write notification, before the result has been published.
    mode = 'stop-write'
    fs.writeFileSync(path.join(root, 'stop.md'), '\uFEFF伤口在左手。\r\n')
    await pool.mutate('/fiction', async tx => { await tx.declare('/fiction/stop.md', 'file'); await tx.declare('/fiction/skipped.md', 'file') })
    let finishWrite, stopWrite, usageWrites = 0
    const endedWrite = new Promise(resolve => { finishWrite = resolve })
    const beforeWriteCalls = calls.length
    await runtime.chat(root, { sessionId: 'conversation', userMessageId: 'stop-write', requestId: 'stop-write', model: 'fixture', provider: 'fixture', stream: true, input: { content: '修改伤口位置' } }, (channel, payload) => {
      if (channel === 'ai:resource-changed') stopWrite = runtime.abortChat('stop-write')
      if (channel === 'ai:chat-stream:end') finishWrite(payload)
    }, () => {
      assert.equal(runtime.hasRunningChats(), true, 'Stopping and persistence must still count as running')
      usageWrites++
    })
    const writeEnd = await endedWrite
    await stopWrite
    assert.equal(runtime.hasRunningChats(), false)
    assert.equal(writeEnd.status, 'stopped')
    assert.equal(calls.length - beforeWriteCalls, 1)
    assert.equal(usageWrites, 1)
    assert.equal(writeEnd.usage.usage.totalTokens, 12)
    assert.equal(fs.readFileSync(path.join(root, 'stop.md'), 'utf8'), '\uFEFF伤口在右手。\r\n')
    assert.equal(fs.existsSync(path.join(root, 'skipped.md')), false)
    const stoppedView = await owner.load()
    assert.equal(stoppedView.runStatus, 'stopped')
    assert.equal(stoppedView.messages.find(message => message.role === 'tool' && message.toolCallId === 'stop-write').status, 'success')
    const stoppedChanges = runtime.readTurnChanges(root, 'stop-write')
    assert.equal(stoppedChanges.status, 'stopped')
    assert.deepEqual(stoppedChanges.files, [{ path: '/fiction/stop.md', before: '\uFEFF伤口在左手。\r\n', after: '\uFEFF伤口在右手。\r\n' }])

    mode = 'completed'
    const send = (host, sessionId, requestId, content = requestId, systemPromptName = 'main-agent') => host.chat(root, {
      sessionId, userMessageId: requestId, requestId, model: 'fixture', provider: 'fixture',
      systemPromptName, stream: false, input: { content },
    }, () => {})
    const updateContext = async stage => {
      runtime.setProjectName(root, 'Project ' + stage)
      await pool.mutate('/memory/memory.md', tx => tx.content('/memory/memory.md', 'Memory ' + stage))
      const skillPath = '/skill/snapshot-skill/SKILL.md'
      await pool.mutate('/skill', async tx => {
        if (!await tx.exist(skillPath)) {
          await tx.declare('/skill/snapshot-skill', 'directory')
          await tx.declare(skillPath, 'file')
        }
        await tx.edit(skillPath, '---\nname: snapshot-skill\ndescription: Catalog ' + stage + '\n---\nBody ' + stage)
      })
    }
    const lastPrompt = () => pi.getCurrentSystemPrompt(calls.at(-1).context.messages)
    const withoutMemory = prompt => prompt.replace(/\n\n<project_memory>\n[\s\S]*?\n<\/project_memory>$/, '')
    await updateContext('first')
    const snapshotId = 'prompt-snapshot'
    assert.ok((await send(runtime, snapshotId, 'bad-template', 'hello', 'missing-fixture-template')).error)
    const selected = '<SelectedText path="/fiction/first.md" offset="2" limit="1">\n正文\n</SelectedText>'
    assert.equal((await send(runtime, snapshotId, 'first-prompt', selected)).error, undefined)
    const initial = lastPrompt()
    for (const value of ['Project first', 'Memory first', 'Catalog first']) assert.ok(initial.includes(value), value)
    assert.deepEqual(Array.from(initial.matchAll(/^## (.+)$/gm), match => match[1]), [
      '身份与目标', '本轮任务与交付边界', '作品依据与冲突处理', '幕后企划', '正文写作与审阅',
      'Skill 与长期记忆', '工具与交付约定', '会话初始环境',
    ])
    assert.match(initial, /^## Skill 与长期记忆\n[\s\S]*?\n<skills>\n[\s\S]*?\n<available_skills>\n[\s\S]*?\n<\/skills>\n\n### 长期记忆$/m)
    assert.match(initial, /^## 工具与交付约定\n\n<cwd>\n\/\n<\/cwd>$/m)
    assert.equal(Array.from(initial.matchAll(/^<(skills|cwd)>$/gm)).length, 2, 'Pi appended duplicate sections')
    assert.doesNotMatch(initial, /^<qings_(?:skill_catalog|tool_context)\/>$|<name>fiction-style-analysis<\/name>/m)
    assert.ok(pi.getCurrentTools(calls.at(-1).context.messages).some(tool => tool.name === 'read' && tool.parameters.properties.requests), 'Tool schema must still reach the model')
    assert.doesNotMatch(initial, /active_file_path|\/fiction\/first\.md/)
    const modelSelection = calls.at(-1).context.messages.findLast(message => message.role === 'user')
    assert.ok(modelSelection.content.some(block => block.type === 'text' && block.text === selected))
    await updateContext('updated')
    assert.equal((await send(runtime, snapshotId, 'second-prompt', '/skill:snapshot-skill')).error, undefined)
    assert.match(lastPrompt(), /<project_memory>\nMemory updated\n<\/project_memory>$/)
    assert.doesNotMatch(lastPrompt(), /Memory first/)
    assert.equal(withoutMemory(lastPrompt()), withoutMemory(initial), 'Refreshing memory changed the frozen prompt or Skill catalog')
    assert.ok(calls.at(-1).context.messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes('Body updated')))

    mode = 'memory-write'
    const beforeMemoryWrite = calls.length
    assert.equal((await send(runtime, snapshotId, 'memory-write-prompt')).error, undefined)
    assert.equal(calls.length - beforeMemoryWrite, 2, 'Memory write should lead to a second model request in the same turn')
    const afterMemoryWrite = calls.at(-1).context.messages
    assert.ok(afterMemoryWrite.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-memory' && !message.isError))
    assert.equal(lastPrompt(), pi.getCurrentSystemPrompt(calls[beforeMemoryWrite].context.messages), 'The memory briefing changed during a tool loop')
    assert.match(lastPrompt(), /<project_memory>\nMemory updated\n<\/project_memory>$/)
    assert.equal((await pool.query('/memory/memory.md', tx => tx.snapshot('/memory/memory.md'))).content, 'Memory written in turn')
    mode = 'completed'

    const original = await runtime.ConversationSession.open(root, snapshotId)
    original.releaseRuntime()
    const reopenedHost = initialize(await loadConversation('conversation-reopened'))
    const reopened = await reopenedHost.ConversationSession.open(root, snapshotId)
    const firstUser = (await reopened.load()).messages.find(message => message.role === 'user')
    await reopened.fork(firstUser.id)
    assert.equal((await send(reopenedHost, snapshotId, 'fork-prompt')).error, undefined)
    assert.equal(withoutMemory(lastPrompt()), withoutMemory(initial), 'The static prompt snapshot did not survive reopen and fork')
    assert.match(lastPrompt(), /<project_memory>\nMemory written in turn\n<\/project_memory>$/)
    reopened.releaseRuntime()
    assert.equal((await send(runtime, 'prompt-snapshot-new', 'new-prompt')).error, undefined)
    for (const value of ['Project updated', 'Memory written in turn', 'Catalog updated']) assert.ok(lastPrompt().includes(value), value)
    ;(await runtime.ConversationSession.open(root, 'prompt-snapshot-new')).releaseRuntime()

    const legacy = await runtime.ConversationSession.open(root, 'legacy-prompt')
    const savedLegacyText = 'Saved writing rules\n\n<runtime_context>\n\n<project_memory description="/memory/memory.md 完整内容。">\nLegacy memory\n</project_memory>\n\n</runtime_context>'
    legacy.manager.appendCustomEntry('qings.system_prompt', {
      text: savedLegacyText,
      skills: [],
    })
    legacy.manager.appendMessage({ role: 'system', content: '', sections: { preamble: savedLegacyText }, timestamp: Date.now() })
    assert.equal((await send(runtime, 'legacy-prompt', 'legacy-refresh')).error, undefined)
    assert.match(lastPrompt(), /Saved writing rules[\s\S]*<project_memory>\nMemory written in turn\n<\/project_memory>$/)
    assert.doesNotMatch(lastPrompt(), /Legacy memory/)
    assert.equal(lastPrompt().match(/^<project_memory\b/gm).length, 1)
    assert.doesNotMatch(JSON.stringify(calls.at(-1).context.messages.filter(message => message.role === 'system')), /Legacy memory/)
    legacy.releaseRuntime()

    await pool.mutate('/memory/memory.md', tx => tx.content('/memory/memory.md', ''))
    assert.equal((await send(runtime, snapshotId, 'clear-memory-prompt')).error, undefined)
    assert.equal(lastPrompt(), withoutMemory(initial), 'Clearing memory left a stale briefing in the request')
    ;(await runtime.ConversationSession.open(root, snapshotId)).releaseRuntime()
    console.log('Verified the real chat → Agent → Pi journal path: host history, frozen prompt rules, per-turn memory refresh, stable caching, terminal projection, usage, errors and awaited cancellation.')
  } finally {
    ;(await runtime.ConversationSession.open(root, 'conversation')).releaseRuntime()
    fs.rmSync(root, { recursive: true, force: true })
    delete globalThis.__qingsFixtureModel
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
