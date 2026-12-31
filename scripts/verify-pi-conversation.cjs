const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const pi = await import('@earendil-works/pi-ai')
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  let inject
  let mode = 'completed', calls = [], began
  globalThis.__qingsFixtureModel = await projectModelFixture(fixture.descriptor, (context, options) => {
    calls.push({ context, options })
    if (inject) {
      const deliver = inject
      inject = undefined
      deliver()
      return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
        { type: 'toolCall', id: 'steer-read', name: 'read', arguments: { requests: [{ path: '/fiction' }] } },
      ] }))
    }
    if (mode === 'skill') {
      if (!context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-skill')) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'fixture-skill', name: 'read', arguments: { requests: [{ path: '/skill/custom-skill-creator/SKILL.md' }] } }] }))
      return fixture.stream(fixture.assistant('# 阅读结论\n\n同一上下文中的完整交付'))
    }
    if (mode === 'tools' && !context.messages.some(message => message.role === 'toolResult' && message.toolCallId === 'fixture-read')) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
      { type: 'toolCall', id: 'fixture-read', name: 'read', arguments: { requests: [{ path: '/fiction' }] } },
      { type: 'toolCall', id: 'fixture-invalid-read', name: 'read', arguments: { requests: [] } },
    ] }))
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
  const loadConversation = name => loadPiFixture(`export { readTurnChanges } from './src/main/project/turn-change-store'; export { getProjectVfs } from './src/main/project/project-vfs'; export { initPromptLoader } from './src/main/llm/prompt-loader'; export { chat, abortChat, hasRunningChats } from './src/main/llm/conversation/chat-run'; export { ConversationSession } from './src/main/llm/conversation/conversation-session'; export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'; export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry'; export { setProjectName } from './src/main/project/project-ui-state-store'; export { projectPiSession } from './src/main/sessions/pi-session-projection'; export { applyChunk } from './src/shared/chat-projection';`, name, {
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
    const { SessionManager } = await import('@earendil-works/pi-coding-agent')
    const liveTools = []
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
      const contextLeaves = []
      const displayEvents = []
      const phases = []
      assert.equal(runtime.hasRunningChats(), false)
      const pendingChat = runtime.chat(root, params, (channel, payload) => {
        if (payload.chunk?.type === 'phase') phases.push(payload.chunk.phase)
        if (channel === 'ai:chat-stream:end') finish(payload)
        if (channel === 'ai:chat-stream:chunk' && 'error' in payload.chunk) errors.push(payload.chunk)
        if (channel === 'ai:chat-stream:chunk' && payload.chunk.type === 'context_usage') {
          contexts.push(payload.chunk.contextTokens)
          breakdowns.push(payload.chunk.contextBreakdown)
          contextLeaves.push(owner.manager.getLeafId())
        }
        if (channel === 'ai:chat-stream:chunk' && payload.chunk.type === 'session_event') {
          displayEvents.push(payload.chunk.event)
          if (status === 'tools') runtime.applyChunk(liveTools, payload.chunk)
        }
        if (status === 'completed' && payload.chunk?.type === 'phase' && payload.chunk.phase === 'finalizing') {
          throw new Error('Simulated progress notification failure')
        }
      })
      assert.equal(runtime.hasRunningChats(), true, 'Preparing a turn must count as running')
      const result = await pendingChat
      assert.equal(result.stream, true)
      if (status === 'stopped') {
        await ready
        assert.equal(runtime.hasRunningChats(), true, 'A waiting model must count as running')
        const duplicate = await runtime.chat(root, params, () => {})
        assert.match(duplicate.error.message, /请求正在运行/)
        assert.equal(runtime.hasRunningChats(), true, 'A duplicate request must not release the original')
        await runtime.abortChat(status)
      }
      const end = await ended
      if (status === 'tools') assert(phases.filter(phase => phase === 'waiting_model').length >= 2, 'Each model round needs a waiting status')
      if (status === 'completed') assert(phases.includes('generating'))
      assert.equal(runtime.hasRunningChats(), false, 'A settled turn must not trigger an exit warning')
      display = await owner.load()
      assert.ok(contexts.length > 0, 'Conversation never published context usage')
      assert.equal(new Set(contextLeaves).size, contextLeaves.length, 'Unchanged journal position published context usage again')
      assert.equal(contexts.at(-1), display.contextTokens, 'Stream context differs from the settled native branch')
      assert.deepEqual(breakdowns.at(-1), display.contextBreakdown, 'Stream prompt estimates differ from the settled native branch')
      assert.ok(display.contextBreakdown.systemPrompt > 0 && display.contextBreakdown.toolDefinitions > 0, 'Real request omitted a prompt category')
      assert.equal(display.runStatus, status === 'tools' ? 'completed' : status)
      assert.equal(end.status, display.runStatus)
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

    const lifecycleParams = { sessionId: 'lifecycle', model: 'fixture', provider: 'fixture', input: { content: '核对轮次收尾' } }
    mode = 'failed'
    const terminal = Promise.withResolvers()
    const settlement = []
    let streamedFailure
    const notificationFailure = await runtime.chat(root, {
      ...lifecycleParams, userMessageId: 'notification', requestId: 'notification', stream: true,
    }, (channel, payload) => {
      if (channel === 'ai:chat-stream:end') {
        settlement.push('end')
        terminal.resolve(payload)
      } else if (payload.chunk?.type === 'phase' && payload.chunk.phase === 'finalizing') {
        settlement.push('finalizing')
      } else if (payload.chunk?.error) {
        settlement.push('error')
        streamedFailure = { type: payload.chunk.error, message: payload.chunk.message }
      } else return
      throw new Error('Simulated delivery failure')
    }, () => settlement.push('usage'))
    assert.equal(notificationFailure.stream, true)
    assert.equal((await terminal.promise).status, 'failed')
    assert.deepEqual(settlement, ['finalizing', 'usage', 'error', 'end'])
    assert.equal(runtime.hasRunningChats(), false)
    const lifecycleOwner = await runtime.ConversationSession.open(root, 'lifecycle')
    const lifecycleFile = lifecycleOwner.manager.getSessionFile()
    const reopenLifecycle = () => runtime.projectPiSession(SessionManager.open(lifecycleFile), 'lifecycle', root)
    assert.equal(reopenLifecycle().runStatus, 'failed')
    assert.match(reopenLifecycle().messages.at(-1).message, /simulated model failure/)
    const directFailure = await runtime.chat(root, {
      ...lifecycleParams, userMessageId: 'direct-failure', requestId: 'direct-failure', stream: false,
    }, () => {})
    assert.deepEqual(directFailure, { stream: false, response: null, error: streamedFailure })
    assert.equal(reopenLifecycle().runStatus, 'failed')

    mode = 'memory-write'
    const usageFailure = await runtime.chat(root, {
      ...lifecycleParams, userMessageId: 'usage-failure', requestId: 'usage-failure', stream: false,
    }, () => {}, () => { throw new Error('Simulated usage write failure') })
    assert.equal(usageFailure.response, null)
    assert.match(usageFailure.error.message, /Simulated usage write failure/)
    assert.equal(runtime.hasRunningChats(), false)
    assert.equal(reopenLifecycle().runStatus, 'failed')
    assert.match(reopenLifecycle().messages.at(-1).message, /Simulated usage write failure/)
    const usageChanges = runtime.readTurnChanges(root, 'usage-failure')
    assert.equal(usageChanges.status, 'failed')
    assert.ok(usageChanges.files.some(file => file.path === '/memory/memory.md' && file.after === 'Memory written in turn'))
    const callsBeforePreparation = calls.length
    const starting = runtime.chat(root, {
      ...lifecycleParams, userMessageId: 'stop-preparing', requestId: 'stop-preparing', stream: true,
    }, () => {})
    const stopping = runtime.abortChat('stop-preparing')
    assert.equal((await starting).stream, false)
    assert.equal(await stopping, undefined)
    assert.equal(reopenLifecycle().runStatus, 'stopped')
    assert.equal(calls.length, callsBeforePreparation, 'Stopped preparation must not contact the model')

    const failedToolOwner = await runtime.ConversationSession.open(root, 'failed-tool-view')
    failedToolOwner.manager.appendMessage(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'private-tool', name: 'read', arguments: {} }] }))
    failedToolOwner.manager.appendMessage({ role: 'toolResult', toolName: 'read', toolCallId: 'private-tool', isError: true, content: [{ type: 'text', text: 'private-provider-diagnostic' }], details: { diagnostic: 'private-provider-diagnostic' }, timestamp: Date.now() })
    const failedToolView = await failedToolOwner.load()
    assert.equal(JSON.stringify(failedToolView).includes('private-provider-diagnostic'), true)
    assert.ok(failedToolView.messages.find(message => message.role === 'tool').toolDisplayName)
    assert.ok(JSON.stringify(failedToolOwner.manager.getEntries()).includes('private-provider-diagnostic'), 'Native diagnostics were removed')
    // Stop from the durable write notification, before the result has been published.
    mode = 'stop-write'
    await pool.transaction('/fiction', async tx => { await tx.declare('/fiction/stop.md', 'file'); await tx.declare('/fiction/skipped.md', 'file') })
    fs.writeFileSync(path.join(root, 'vfs/fiction/stop.md'), '\uFEFF伤口在左手。\r\n')
    let finishWrite, stopWrite, runningWhenSaving, usageWrites = 0
    const endedWrite = new Promise(resolve => { finishWrite = resolve })
    const beforeWriteCalls = calls.length
    await runtime.chat(root, { sessionId: 'conversation', userMessageId: 'stop-write', requestId: 'stop-write', model: 'fixture', provider: 'fixture', stream: true, input: { content: '修改伤口位置' } }, (channel, payload) => {
      if (channel === 'ai:resource-changed') stopWrite = runtime.abortChat('stop-write')
      if (channel === 'ai:chat-stream:end') {
        finishWrite(payload)
        throw new Error('Simulated delivery failure after stopping')
      }
    }, () => {
      runningWhenSaving = runtime.hasRunningChats()
      usageWrites++
    })
    const writeEnd = await endedWrite
    assert.deepEqual(await stopWrite, writeEnd.usage)
    assert.equal(runningWhenSaving, true, 'Stopping and persistence must still count as running')
    assert.equal(runtime.hasRunningChats(), false)
    assert.equal(writeEnd.status, 'stopped')
    assert.equal(calls.length - beforeWriteCalls, 1)
    assert.equal(usageWrites, 1)
    assert.equal(writeEnd.usage.usage.totalTokens, 12)
    assert.equal(fs.readFileSync(path.join(root, 'vfs/fiction/stop.md'), 'utf8'), '\uFEFF伤口在右手。\r\n')
    assert.equal(fs.existsSync(path.join(root, 'vfs/fiction/skipped.md')), false)
    const stoppedView = await owner.load()
    assert.equal(stoppedView.runStatus, 'stopped')
    assert.equal(stoppedView.messages.find(message => message.role === 'tool' && message.toolCallId === 'stop-write').status, 'success')
    const stoppedChanges = runtime.readTurnChanges(root, 'stop-write')
    assert.equal(stoppedChanges.status, 'stopped')
    assert.deepEqual(stoppedChanges.files, [{ path: '/fiction/stop.md', before: '\uFEFF伤口在左手。\r\n', after: '\uFEFF伤口在右手。\r\n' }])

    const reopenedTools = SessionManager.open(owner.manager.getSessionFile())
    const toolCards = manager => runtime.projectPiSession(manager, 'conversation', root).messages.filter(message => message.role === 'tool' && liveTools.some(tool => tool.toolCallId === message.toolCallId))
    const cards = toolCards(reopenedTools)
    assert.deepEqual(cards.map(card => card.status), ['success', 'error'])
    assert.equal(reopenedTools.getEntries().some(entry => entry.type === 'custom' && entry.customType === 'qings.tool'), false)
    for (const card of cards) {
      const live = liveTools.find(tool => tool.toolCallId === card.toolCallId)
      for (const key of ['status', 'output', 'error', 'displayDetails']) assert.equal(card[key], live[key], `${card.toolCallId}: persisted ${key}`)
      const entry = reopenedTools.getEntries().find(entry => entry.type === 'message' && entry.message.role === 'toolResult' && entry.message.toolCallId === card.toolCallId)
      assert.equal(entry.message.details.receipt.ok, card.status === 'success')
      reopenedTools.appendCustomEntry('qings.tool', { entryId: entry.id, displayDetails: card.displayDetails })
    }
    assert.deepEqual(toolCards(SessionManager.open(reopenedTools.getSessionFile())), cards)

    mode = 'completed'
    const send = (host, sessionId, requestId, content = requestId, systemPromptName = 'main-agent') => host.chat(root, {
      sessionId, userMessageId: requestId, requestId, model: 'fixture', provider: 'fixture',
      systemPromptName, stream: false, input: { content },
    }, () => {})
    const updateContext = async stage => {
      runtime.setProjectName(root, 'Project ' + stage)
      await pool.transaction('/memory/memory.md', tx => tx.content('/memory/memory.md', 'Memory ' + stage))
      const skillPath = '/skill/snapshot-skill/SKILL.md'
      await pool.transaction('/skill', async tx => {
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
      '身份与目标', '资料获取', '回复中的文件引用', '作者与作品', '叙述与故事', '人物', '深入理解与创作的方法', '虚拟文件系统',
      'Skill', '长期记忆', '当前项目记忆',
    ])
    assert.match(initial, /^## Skill\n\n<skills>\n[\s\S]*?\n<available_skills>[\s\S]*?\n<\/skills>\n\n## 长期记忆$/m)
    assert.match(initial, /\n## 当前项目记忆\n\n<project_memory>\nMemory first\n<\/project_memory>$/)
    assert.equal(Array.from(initial.matchAll(/^<skills>$/gm)).length, 1, 'Pi appended duplicate Skill sections')
    assert.doesNotMatch(initial, /^<cwd>|^<qings_\w+\/>$|<name>fiction-style-analysis<\/name>/m)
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

    const reopenedHost = initialize(await loadConversation('conversation-reopened'))
    const reopened = await reopenedHost.ConversationSession.open(root, snapshotId)
    const firstUser = (await reopened.load()).messages.find(message => message.role === 'user')
    await reopened.fork(firstUser.id)
    assert.equal((await send(reopenedHost, snapshotId, 'fork-prompt')).error, undefined)
    assert.equal(withoutMemory(lastPrompt()), withoutMemory(initial), 'The static prompt snapshot did not survive reopen and fork')
    assert.match(lastPrompt(), /<project_memory>\nMemory written in turn\n<\/project_memory>$/)
    assert.equal((await send(runtime, 'prompt-snapshot-new', 'new-prompt')).error, undefined)
    for (const value of ['Project updated', 'Memory written in turn', 'Catalog updated']) assert.ok(lastPrompt().includes(value), value)

    const legacy = await runtime.ConversationSession.open(root, 'legacy-prompt')
    const savedLegacyText = 'Saved writing rules\n\n<qings_tool_context/>\n\n<runtime_context>\n\n<project_memory description="/memory/memory.md 完整内容。">\nLegacy memory\n</project_memory>\n\n</runtime_context>'
    legacy.manager.appendCustomEntry('qings.system_prompt', {
      text: savedLegacyText,
      skills: [],
    })
    legacy.manager.appendMessage({ role: 'system', content: '', sections: { preamble: savedLegacyText }, timestamp: Date.now() })
    assert.equal((await send(runtime, 'legacy-prompt', 'legacy-refresh')).error, undefined)
    assert.match(lastPrompt(), /^Saved writing rules/)
    assert.doesNotMatch(lastPrompt(), /Legacy memory|Memory written in turn|<project_memory\b|<cwd>|<qings_tool_context\/>/)
    assert.doesNotMatch(JSON.stringify(calls.at(-1).context.messages.filter(message => message.role === 'system')), /Legacy memory/)

    await pool.transaction('/memory/memory.md', tx => tx.content('/memory/memory.md', ''))
    assert.equal((await send(runtime, snapshotId, 'clear-memory-prompt')).error, undefined)
    assert.equal(lastPrompt(), withoutMemory(initial), 'Clearing memory left a stale briefing in the request')
    const steering = await runtime.ConversationSession.open(root, 'steering')
    const extra = { sessionId: steering.id, requestId: 'running', id: 'extra', input: { content: '保留人物语气' } }
    const delivered = []
    let admission
    inject = () => {
      admission = (async () => {
        await assert.rejects(steering.steer({ ...extra, requestId: 'wrong' }))
        await steering.steer(extra)
        await steering.steer({ ...extra, id: 'second', input: { content: '只写两段' } })
      })()
    }
    const count = calls.length
    const end = Promise.withResolvers()
    await runtime.chat(root, { ...lifecycleParams, sessionId: steering.id, requestId: 'running', userMessageId: 'start', stream: true }, (channel, data) => {
      if (channel === 'ai:chat-stream:end') end.resolve(data)
      if (data.chunk?.type === 'steering_delivered') delivered.push(data.chunk.id)
    })
    assert.equal((await end.promise).status, 'completed')
    await admission
    assert.deepEqual(delivered, ['extra', 'second'])
    assert.equal(calls.length, count + 2)
    assert.deepEqual(calls.at(-1).context.messages.slice(-3).map(m => m.role), ['toolResult','user','user'])
    assert.deepEqual(calls.at(-1).context.messages.slice(-2).map(m => m.content[0].text), ['保留人物语气','只写两段'])
    const history = await (await reopenedHost.ConversationSession.open(root, steering.id)).load()
    assert.deepEqual(history.messages.filter(m => m.steeringId).map(m => m.content), ['保留人物语气','只写两段'])
    assert.equal(history.messages.filter(m => m.requestId).length, 1)
    await assert.rejects(steering.steer(extra))
    // Hold one root call open, fork its completed history and run the copy concurrently.
    mode = 'stopped'
    const started = Promise.withResolvers()
    began = started.resolve
    const stopped = Promise.withResolvers()
    await runtime.chat(root, { ...lifecycleParams, sessionId: steering.id, requestId: 'background', userMessageId: 'background', stream: true }, (channel, data) => {
      if (channel === 'ai:chat-stream:end') stopped.resolve(data)
    })
    await started.promise
    await steering.steer({ ...extra, id: 'undelivered', requestId: 'background' })
    const copy = await steering.branchSession(history.messages.at(-1).branchPointId)
    assert.equal(copy.messages.length, history.messages.length)
    mode = 'completed'
    assert.equal((await send(runtime, copy.id, 'independent')).error, undefined)
    assert.equal(runtime.hasRunningChats(root), true)
    await runtime.abortChat('background')
    assert.equal((await stopped.promise).status, 'stopped')
    assert.equal((await steering.load()).messages.some(item => item.steeringId === 'undelivered'), false)
    assert.equal((await (await runtime.ConversationSession.open(root, copy.id)).load()).runStatus, 'completed')
    assert.equal(runtime.hasRunningChats(root), false)
    console.log('Verified chat → Agent → Pi journal: fixed prompt, per-turn memory, tool receipt reload, shared settlement, failed notifications and awaited cancellation.')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    delete globalThis.__qingsFixtureModel
  }
}
const watchdog = setTimeout(() => { console.error('Conversation verification did not settle'); process.exit(1) }, 30000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(watchdog))
