const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const { randomUUID } = require('node:crypto')
const { createServer } = require('node:http')
const { app } = require('electron')
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('in-process-gpu')
const timedOut = () => { console.error('Subagent verification timed out'); app.exit(1) }
let timer = setTimeout(timedOut, 60000)
async function main() {
  await app.whenReady()
  const artifact = path.resolve('out/main/verify-subagent.mjs')
  await require('esbuild').build({ stdin: { contents: `
    export { discoverAgents } from './src/main/llm/subagents/upstream/agents';
    export { configureProjectVfs, getProjectVfs } from './src/main/project/project-vfs';
    export { createSubagentTool } from './src/main/llm/tools/subagent';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
    export { initializeToolRegistryConfiguration, createProjectTools } from './src/main/llm/registry/tool-registry';
    export { beginTurnChanges, getTurnChangeSummary } from './src/main/project/turn-change-store';
    export { runPiSession } from './src/main/llm/runtime/pi-agent-runtime';
    export { projectPiSession } from './src/main/sessions/pi-session-projection';
    export { chat } from './src/main/llm/conversation/chat-run';
    export { ConversationSession } from './src/main/llm/conversation/conversation-session';
    export { initPromptLoader } from './src/main/llm/prompt-loader';
    export { setApiKey } from './src/main/desktop/secretStore';
    export { saveAISettings } from './src/main/project/ai-settings-store';
    export { updateModelConfig } from './src/main/project/model-config-store';
  `, resolveDir: process.cwd(), loader: 'ts' }, outfile: artifact, platform: 'node', format: 'esm', bundle: true, packages: 'external', plugins: [require('./module-path-fixture.cjs').modulePathPlugin()], define: { __dirname: process.env.QINGS_VERIFY_PACKAGED === '1' ? JSON.stringify(path.resolve('dist/win-unpacked/resources/app.asar/out/main')) : 'import.meta.dirname' } })
  const runtime = await import(pathToFileURL(artifact).href)
  const { modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')
  const fixture = await modelFixture()
  runtime.initializeRuntimeConfiguration(path.resolve('resources/ai'))
  runtime.initializeToolRegistryConfiguration(path.resolve('resources/ai'))
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-subagents-'))
  const {getCurrentSystemPrompt}=await import('@earendil-works/pi-ai')
  const packagedRoles = runtime.discoverAgents()
  clearTimeout(timer)
  timer = setTimeout(timedOut, 60000 + packagedRoles.length * 3000)
  const aiFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-agent-resources-'))
  fs.cpSync(path.resolve('resources/ai'), aiFixture, { recursive: true })
  fs.mkdirSync(path.join(aiFixture, 'subagents'), { recursive: true })
  const queryRole = 'bridge-probe-' + randomUUID()
  const probePrompt = '执行范围明确的独立任务，只用获准工具，交回完整报告与来源。'
  fs.writeFileSync(path.join(aiFixture, 'subagents', queryRole + '.md'), '---\n' + JSON.stringify({ name: queryRole, description: '测试独立任务与来源传输', tools: ['search', 'read'], access: { workspace: 'read', plot: 'read', skills: 'read', memory: 'none' } }) + '\n---\n' + probePrompt)
  runtime.initializeRuntimeConfiguration(aiFixture)
  runtime.initializeToolRegistryConfiguration(aiFixture)
  runtime.configureProjectVfs(aiFixture)
  const rolePrompts = new Map([...packagedRoles.map(role => [role.name, role.systemPrompt]), [queryRole, probePrompt]])
  function assertRolePrompt(context, role) {
    const system = context.messages.find(message => message.role === 'system')
    assert.equal(system.sections.preamble, rolePrompts.get(role), 'The packaged role must replace the default coding prompt')
    assert.deepEqual(Object.keys(system.sections).sort(), ['cwd', 'preamble'], 'Default tools, rules, docs and append sections must be absent')
    assert.doesNotMatch(getCurrentSystemPrompt(context.messages), /expert coding assistant|专业编程助手|Pi documentation|Pi 文档|Additional docs|补充文档/)
  }
  let usage = 0, modelCalls = 0
  fs.writeFileSync(path.join(root, 'chapter.md'), 'project evidence')
  const pool = await runtime.getProjectVfs(root)
  await pool.transaction('/fiction', tx => tx.declare('/fiction/chapter.md', 'file'))
  const queryContext = { rootPath: root, resourceAccess: { workspace: 'read', plot: 'read', skills: 'read' }, memoryAccess: 'none' }
  const schemas = runtime.createProjectTools(queryContext)
  let mode = 'normal', begun
  const largeReport = '界'.repeat(96 * 1024) + '¢€😀\r\n尾部'
  const model = await projectModelFixture(fixture.descriptor, (context, options) => {
    modelCalls++
    assert(!getCurrentSystemPrompt(context.messages).includes(root.replace(/\\/g,'/')))
    assert.match(getCurrentSystemPrompt(context.messages),/<cwd>\n\/\n<\/cwd>/)
    assertRolePrompt(context, queryRole)
    const task = context.messages.filter(m => m.role === 'user').at(-1)
    if (mode === 'cancel') {
      return cancellationStream(options)
    }
    if (mode === 'large') return fixture.stream(fixture.assistant('', { content: [{ type: 'text', text: largeReport }, { type: 'thinking', thinking: 'private thought' }, { type: 'text', text: 'FINAL BLOCK' }] }))
    if (mode === 'failure') return fixture.stream(fixture.assistant('阶段核查发现伤口矛盾',{stopReason:'error',errorMessage:'model failed'}))
    if (mode === 'empty-failure') {
      if (!context.messages.some(message => message.role === 'toolResult')) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
        { type: 'text', text: '阶段核查发现伤口矛盾' },
        { type: 'thinking', thinking: 'private phase thought' },
        { type: 'text', text: '待继续核对第二章' },
        { type: 'toolCall', id: 'phase-read', name: 'read', arguments: { requests: [{ path: '/fiction/chapter.md' }] } },
      ] }))
      return fixture.stream(fixture.assistant('', { content: [], stopReason: 'error', errorMessage: 'model failed' }))
    }
    if (['invalid', 'unknown'].includes(mode)) {
      const result = context.messages.find(m => m.role === 'toolResult')
      if (!result) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'preflight', name: mode === 'unknown' ? 'missing' : 'read', arguments: { requests: [{ path: '/fiction/chapter.md', offset: 0 }] } }] }))
      assert.equal(result.isError, true)
      assert.equal(result.details.receipt.ok, false)
      assert.equal(result.details.receipt.tool_id, 'preflight')
      assert.match(result.content[0].text, mode === 'unknown' ? /^<tool_not_found.*Supported tools:/s : /^<qings_read.*offset/s)
      return fixture.stream(fixture.assistant('handled preflight failure'))
    }
    if (!context.messages.some(m => m.role === 'toolResult')) return fixture.stream(fixture.assistant('', {stopReason:'toolUse',content:[{type:'toolCall',id:'read',name:'read',arguments:{ requests: [{ path: '/fiction/chapter.md' }] }}]}))
    const receipt = context.messages.find(m => m.role === 'toolResult')
    assert.match(receipt.content[0].text, /^<qings_read/)
    assert.equal(receipt.details.receipt.tool_id, 'read', 'Child bridge request ID replaced the model call ID')
    assert.equal(receipt.details.receipt.data.items[0].text, 'project evidence')
    return fixture.stream(fixture.assistant('evidence: '+JSON.stringify(task.content)))
  })
  const {createAssistantMessageEventStream} = await import('@earendil-works/pi-ai')
  const cancellationStream = options => { const output=createAssistantMessageEventStream(); options.signal.addEventListener('abort',()=>{ const msg=fixture.assistant('',{stopReason:'aborted'});output.push({type:'error',reason:'aborted',error:msg});output.end(msg) },{once:true});begun();return output }
  const tool = runtime.createSubagentTool({root,model,tools:schemas,context:queryContext,onUsage:u=>{usage+=u.usage.totalTokens}})
  const ctx={cwd:root,model:fixture.descriptor,thinkingLevel:'off',hasUI:false,isProjectTrusted:()=>true}
  try {
    assert.deepEqual(Object.keys(tool.parameters.properties).sort(),['agent','task'])
    assert.deepEqual([...tool.parameters.required].sort(),['agent','task'])
    assert.equal(tool.parameters.additionalProperties,false)
    const updates = [], models = []
    let result=await tool.execute('single',{agent:queryRole,task:'single'},undefined,update => {
      const { subagentStep, subagentModel } = update.details
      if (subagentStep) updates.push(subagentStep)
      if (subagentModel) models.push(subagentModel)
    },ctx)
    assert.equal(result.details.receipt.ok, true)
    assert.equal(result.details.receipt.data.agent, queryRole)
    assert.match(result.content[0].text,/evidence/)
    assert.deepEqual(updates.map(step => [step.toolCallId, step.status]), [['read', 'running'], ['read', 'success']])
    assert.deepEqual(result.details.subagent.steps, updates.slice(-1))
    assert.deepEqual(result.details.subagent.reads, [{ toolCallId: 'read', items: ['project evidence'] }])
    const mainModel = { provider: fixture.descriptor.provider, model: fixture.descriptor.id }
    assert.deepEqual(models, [mainModel], 'The bound main model is used when no auxiliary model is configured')
    assert.deepEqual(result.details.subagent.model, mainModel)
    assert.equal(modelCalls,2);assert.equal(usage,24)
    for (const scenario of ['invalid', 'unknown']) {
      mode = scenario
      const preflight = await tool.execute(scenario, { agent: queryRole, task: 'preflight' }, undefined, undefined, ctx)
      assert.equal(preflight.details.receipt.ok, true)
    }
    mode = 'normal'
    const before=modelCalls
    await assert.rejects(tool.execute('legacy-parallel',{tasks:[{agent:queryRole,task:'x'}]},undefined,undefined,ctx),/未知子任务角色/)
    await assert.rejects(tool.execute('legacy-chain',{chain:[{agent:queryRole,task:'x'}]},undefined,undefined,ctx),/未知子任务角色/)
    await assert.rejects(tool.execute('unknown',{agent:'missing-role',task:'x'},undefined,undefined,ctx),/可用角色：/)
    await assert.rejects(tool.execute('wrong-model',{agent:queryRole,task:'x'},undefined,undefined,{...ctx,model:{...fixture.descriptor,id:'another-model'}}),/已绑定的项目模型/)
    await assert.rejects(tool.execute('outside-project',{agent:queryRole,task:'x'},undefined,undefined,{...ctx,cwd:path.dirname(root)}),/项目|路径/)
    assert.equal(modelCalls,before)
    mode='large';result=await tool.execute('large',{agent:queryRole,task:'large output'},undefined,undefined,ctx)
    assert.equal(result.details.receipt.data.report === largeReport + '\nFINAL BLOCK', true, 'Real CLI corrupted the full Unicode report')
    assert.ok(result.content[0].text.endsWith('FINAL BLOCK</qings_report>\n</qings_subagent>'))
    assert.ok(Buffer.byteLength(result.content[0].text,'utf8') > 50*1024)
    mode = 'failure'
    const failure = await tool.execute('failure', { agent: queryRole, task: 'x' }, undefined, undefined, ctx)
    assert.equal(failure.isError, true)
    assert.match(failure.content[0].text, /model failed[\s\S]*阶段核查发现伤口矛盾/)
    mode = 'empty-failure'
    const emptyFailure = await tool.execute('empty-failure', { agent: queryRole, task: 'x' }, undefined, undefined, ctx)
    assert.equal(emptyFailure.isError, true)
    assert.equal(emptyFailure.content[0].text, 'model failed\n\n阶段报告：\n阶段核查发现伤口矛盾\n待继续核对第二章')
    mode = 'cancel'
    const controller = new AbortController()
    const ready = new Promise(resolve => { begun = resolve })
    const pending = tool.execute('cancel', { agent: queryRole, task: 'x' }, controller.signal, undefined, ctx)
    await ready
    controller.abort()
    const cancelled = await pending
    assert.equal(cancelled.isError, true)
    assert.match(cancelled.content[0].text, /aborted/)
    assert.deepEqual(cancelled.details.subagent.model, mainModel)
    mode='normal'
    await pool.transaction('/fiction/chapter.md', tx => tx.edit('/fiction/chapter.md', '原始正文'))
    const turn = runtime.beginTurnChanges(root, 'delegated-edit')
    const changes=[]
    const context={memoryAccess:'write',rootPath:root,resourceAccess:{workspace:'write',plot:'write',skills:'write'},onFilesCommitted:turn.record,sendResourceChanged:p=>changes.push(p)}
    const domainTools=runtime.createProjectTools(context)
    // Exercise every packaged role through the real CLI.
    for (const role of rolePrompts.keys()) {
      const roleModel = await projectModelFixture(fixture.descriptor, childContext => {
        assertRolePrompt(childContext, role)
        return fixture.stream(fixture.assistant('小说角色核对完成'))
      })
      const roleTool = runtime.createSubagentTool({ root, model: roleModel, tools: domainTools, context, onUsage: () => {} })
      await roleTool.execute('role-' + role, { agent: role, task: '核对小说角色' }, undefined, undefined, ctx)
    }
    const {getCurrentTools}=await import('@earendil-works/pi-ai')
    // A synthetic role exercises the bridge independently of the installed role roster.
    // Give the parent write, memory and media context; none may implicitly enter the child.
    const readOnlyRoles = [queryRole]
    const references = ['/skill/media-design/references/story-and-acting.md', '/skill/media-design/references/video-direction.md']
    const videoContext = { ...context, resourceAccess: { workspace: 'write', plot: 'read', skills: 'read' } }
    const videoTools = runtime.createProjectTools(videoContext)
    const videoBefore = fs.readFileSync(path.join(root, 'chapter.md'), 'utf8')
    await pool.transaction('/memory', async tx => { await tx.declare('/memory/private.md', 'file'); await tx.edit('/memory/private.md', 'PRIVATE_MEMORY_FILE_CONTENT'); await tx.declare('/memory/probe.md', 'file') })
    // Valid synthetic 8x8 PNG: Pi normalizes/decode-checks prompt images and omits invalid bytes.
    const videoImage = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGOQtInCihiGlgQACIcrweRUH68AAAAASUVORK5CYII='
    const contextImages = messages => messages.flatMap(message => Array.isArray(message.content) ? message.content.filter(block => block.type === 'image') : [])
    const blockTypes = messages => messages.map(message => ({ role: message.role, blocks: Array.isArray(message.content) ? message.content.map(block => block.type) : typeof message.content }))
    const { SessionManager: VideoSessionManager } = await import('@earendil-works/pi-coding-agent')
    for (const role of readOnlyRoles) {
      assert.ok(rolePrompts.has(role), 'Missing packaged video role: ' + role)
      assert.match(tool.parameters.properties.agent.description, new RegExp(role), 'Role must be discoverable in the agent parameter')
      const paths = references
      const parentMarker = 'PRIVATE_PARENT_' + role
      const historyMarker = 'PRIVATE_HISTORY_' + role
      const task = '范围：已整合版本 v2、Video V001；读取明确交接参考：' + paths.join('、')
      let childRequests = 0, parentRequests = 0
      const videoModel = await projectModelFixture(fixture.descriptor, (childContext, options) => {
        if (options.cacheRetention !== 'none') {
          parentRequests++
          const parentSubagent = getCurrentTools(childContext.messages).find(item => item.name === 'subagent')
          assert.match(parentSubagent.parameters.properties.agent.description, new RegExp(role), 'Role catalog must reach the parent model')
          const returned = childContext.messages.find(message => message.role === 'toolResult' && message.toolName === 'subagent')
          if (returned) {
            assert.equal(returned.isError, false)
            assert.equal(returned.details.receipt.data.report, role + ' report; memory denied; missing assets pending')
            return fixture.stream(fixture.assistant('主会话收到专业报告'))
          }
          assert.ok(JSON.stringify(childContext.messages).includes(historyMarker), 'Parent history fixture did not reach the parent')
          const images = contextImages(childContext.messages)
          assert.equal(images.length, 1, 'Parent media fixture did not reach the parent: ' + JSON.stringify(blockTypes(childContext.messages)))
          assert.equal(images[0].mimeType, 'image/png')
          assert.ok(images[0].data.length > 0, 'Parent image bytes were omitted')
          return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'video-delegate', name: 'subagent', arguments: { agent: role, task } }] }))
        }
        childRequests++
        assertRolePrompt(childContext, role)
        assert.deepEqual(getCurrentTools(childContext.messages).map(item => item.name).sort(), ['read', 'search'], 'Read-only video roles must not receive writes, media or recursive delegation')
        const serialized = JSON.stringify(childContext.messages)
        assert.ok(!serialized.includes(parentMarker) && !serialized.includes(historyMarker), 'Child implicitly inherited parent history or memory')
        assert.ok(!serialized.includes('PRIVATE_MEMORY_FILE_CONTENT'), 'Child disclosed private memory content')
        assert.equal(contextImages(childContext.messages).length, 0, 'Child implicitly inherited media: ' + JSON.stringify(blockTypes(childContext.messages)))
        const users = childContext.messages.filter(message => message.role === 'user')
        assert.equal(users.length, 1)
        assert.ok(JSON.stringify(users[0].content).includes(task), 'Explicit version, scope and paths did not reach child')
        const receipts = childContext.messages.filter(message => message.role === 'toolResult')
        if (!receipts.length) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
          { type: 'toolCall', id: 'video-reference', name: 'read', arguments: { requests: paths.map(file => ({ path: file, limit: -1 })) } },
          { type: 'toolCall', id: 'video-memory', name: 'read', arguments: { requests: [{ path: '/memory/private.md' }] } },
          { type: 'toolCall', id: 'video-write', name: 'write', arguments: { path: '/fiction/chapter.md', content: 'forbidden change' } },
          { type: 'toolCall', id: 'video-recursive', name: 'subagent', arguments: { agent: queryRole, task: 'forbidden delegation' } },
          { type: 'toolCall', id: 'video-media', name: 'image_generate', arguments: { prompt: 'forbidden generation' } },
        ] }))
        const reference = receipts.find(message => message.toolCallId === 'video-reference')
        assert.equal(reference.isError, false)
        for (const [index, file] of references.entries()) {
          assert.equal(reference.details.receipt.data.items[index].text, fs.readFileSync(path.resolve('resources/ai/skills', file.slice('/skill/'.length)), 'utf8'), 'Explicit shared/production reference must be read through the guarded resource tool')
        }
        const memory = receipts.find(message => message.toolCallId === 'video-memory')
        assert.equal(memory.details.receipt.data.items[0].text, undefined, 'Child disclosed a memory resource')
        assert.ok(memory.details.receipt.data.items[0].error, 'Child memory access must be denied explicitly')
        for (const id of ['video-write', 'video-recursive', 'video-media']) {
          const denied = receipts.find(message => message.toolCallId === id)
          assert.equal(denied.isError, true, id + ' was unexpectedly admitted')
          assert.equal(denied.details.receipt.ok, false)
          assert.match(denied.content[0].text, /^<tool_not_found/)
        }
        return fixture.stream(fixture.assistant(role + ' report; memory denied; missing assets pending'))
      })
      const manager = VideoSessionManager.inMemory(root)
      manager.appendMessage({ role: 'user', content: historyMarker, timestamp: Date.now() })
      manager.appendMessage(fixture.assistant('历史回复'))
      const videoDelegate = runtime.createSubagentTool({ root, model: videoModel, tools: videoTools, context: videoContext, onUsage: () => {} })
      const videoRun = await runtime.runPiSession(videoModel, '主会话记忆：' + parentMarker, { role: 'user', content: [
        { type: 'text', text: '检查视频协作' },
        { type: 'image', mimeType: 'image/png', data: videoImage },
      ], timestamp: Date.now() }, videoTools, undefined, undefined, { cwd: root, sessionManager: manager, extraTools: [videoDelegate] })
      assert.equal(parentRequests, 2)
      assert.equal(childRequests, 2)
      assert.ok(videoRun.messages.some(message => message.role === 'assistant' && JSON.stringify(message.content).includes('主会话收到专业报告')))
      assert.equal(fs.readFileSync(path.join(root, 'chapter.md'), 'utf8'), videoBefore, 'Video role altered the manuscript')
    }
    // A fact query reads real sources and returns its complete attributed report to the parent.
    // The scripted model checks transport/permissions, not literary or citation-generation quality.
    const evidence = '她把信藏进抽屉。\n她担心弟弟读到后离家。\n第二天，她把信交给了老师。'
    await pool.transaction('/fiction/chapter.md', tx => tx.edit('/fiction/chapter.md', evidence))
    const report = '正文事实：她先藏信，第二天交给老师。[来源](/fiction/chapter.md:1)，第 1–3 行。\n' +
      '正文事实：她担心弟弟读信后离家。[来源](/fiction/chapter.md:2)，第 2 行：“她担心弟弟读到后离家。”\n' +
      '推断：藏信可能是为了阻止弟弟离家，交给老师的确切动机无法确定。\n' +
      '已查本章第 1–3 行，截止本章结尾；指定的缺失章节不可读，不能保证覆盖此前原因。'
    const question = '查询藏信到交信的过程和她当时的心理，截止本章末；入口 /fiction/chapter.md、/fiction/missing.md，逐项附来源。'
    const researchModel = await projectModelFixture(fixture.descriptor, (c, options) => {
      if (options.cacheRetention !== 'none') {
        const returned = c.messages.find(m => m.role === 'toolResult' && m.toolName === 'subagent')
        if (returned) {
          assert.equal(returned.details.receipt.data.report, report, 'Source references or uncertainty lost at parent boundary')
          assert.ok(returned.content[0].text.includes('/fiction/chapter.md:2'))
          return fixture.stream(fixture.assistant('主会话根据来源继续创作'))
        }
        const catalog = getCurrentTools(c.messages).find(t => t.name === 'subagent')
        assert.ok(catalog.parameters.properties.agent.description.includes(queryRole + ':'))
        return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
          { type: 'toolCall', id: 'query', name: 'subagent', arguments: { agent: queryRole, task: question } },
        ] }))
      }
      assertRolePrompt(c, queryRole)
      assert.deepEqual(getCurrentTools(c.messages).map(t => t.name).sort(), ['read', 'search'])
      assert.ok(!JSON.stringify(c.messages).includes('PRIVATE_RESEARCH_PARENT'))
      assert.ok(JSON.stringify(c.messages.find(m => m.role === 'user')).includes(question))
      const receipts = c.messages.filter(m => m.role === 'toolResult')
      if (!receipts.length) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
        { type: 'toolCall', id: 'sources', name: 'read', arguments: { requests: [{ path: '/fiction/chapter.md', offset: 1, limit: -1 }, { path: '/fiction/missing.md' }, { path: '/memory/private.md' }] } },
        { type: 'toolCall', id: 'blocked-write', name: 'write', arguments: { path: '/fiction/chapter.md', mode: 'overwrite', content: 'forbidden' } },
      ] }))
      const items = receipts.find(m => m.toolCallId === 'sources').details.receipt.data.items
      assert.equal(items[0].text, evidence)
      assert.equal(items[0].pagination.offset, 1)
      assert.equal(items[0].pagination.total, 3)
      assert.ok(items[1].error && items[2].error)
      assert.equal(receipts.find(m => m.toolCallId === 'blocked-write').isError, true)
      return fixture.stream(fixture.assistant(report))
    })
    const researchTool = runtime.createSubagentTool({ root, model: researchModel, tools: videoTools, context: videoContext, onUsage: () => {} })
    const research = await runtime.runPiSession(researchModel, 'PRIVATE_RESEARCH_PARENT', { role: 'user', content: question, timestamp: Date.now() }, videoTools, undefined, undefined, { cwd: root, extraTools: [researchTool] })
    assert.ok(research.messages.some(m => m.role === 'assistant' && JSON.stringify(m.content).includes('根据来源继续创作')))
    assert.equal(fs.readFileSync(path.join(root, 'chapter.md'), 'utf8'), evidence)
    assert.equal(changes.length, 0)
    turn.finish('completed')
    assert.equal(runtime.getTurnChangeSummary(root, 'delegated-edit'), null)
    // Add a role using only Markdown, then vary declared/parent access through the real CLI.
    const policyRole = 'policy-probe-' + randomUUID()
    const policyFile = path.join(aiFixture, 'subagents', policyRole + '.md')
    const policyTurn = runtime.beginTurnChanges(root, 'policy-probe')
    const policyContext = { ...context, onFilesCommitted: policyTurn.record }
    for (const scenario of [
      { access: { workspace: 'read', plot: 'none', skills: 'none', memory: 'none' }, expected: ['read'], parent: policyContext },
      { access: { workspace: 'none', plot: 'none', skills: 'none', memory: 'none' }, expected: [], parent: policyContext },
      { access: { workspace: 'write', plot: 'none', skills: 'none', memory: 'write' }, expected: ['read'], parent: { ...policyContext, memoryAccess: 'none', resourceAccess: { workspace: 'read', plot: 'write', skills: 'none' } } },
      { access: { workspace: 'read', plot: 'none', skills: 'none', memory: 'write' }, expected: ['read', 'write'], parent: policyContext, save: true },
    ]) {
      fs.writeFileSync(policyFile, '---\n' + JSON.stringify({ name: policyRole, description: '验证声明权限', tools: ['read', 'write'], access: scenario.access }) + '\n---\n只执行本轮权限验证。')
      const parentTools = runtime.createProjectTools(scenario.parent)
      const policyModel = await projectModelFixture(fixture.descriptor, c => {
        assert.deepEqual(getCurrentTools(c.messages).map(t => t.name).sort(), scenario.expected, 'Child activation must equal admitted bridge tools, including no built-in fallback')
        const receipts = c.messages.filter(m => m.role === 'toolResult')
        if (!receipts.length) return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [
          { type: 'toolCall', id: 'policy-memory', name: 'write', arguments: { path: '/memory/probe.md', mode: 'overwrite', content: '权限验证记忆' } },
          { type: 'toolCall', id: 'policy-fiction', name: 'write', arguments: { path: '/fiction/chapter.md', mode: 'overwrite', content: 'forbidden' } },
        ] }))
        assert.equal(receipts.find(m => m.toolCallId === 'policy-memory').isError, !scenario.save)
        assert.equal(receipts.find(m => m.toolCallId === 'policy-fiction').isError, true)
        return fixture.stream(fixture.assistant('权限交集核对完成'))
      })
      const delegated = runtime.createSubagentTool({ root, model: policyModel, tools: parentTools, context: scenario.parent, onUsage: () => {} })
      assert.ok(delegated.parameters.properties.agent.description.includes(policyRole + ': 验证声明权限'))
      await delegated.execute('policy', { agent: policyRole, task: '验证已声明的工具与分区权限' }, undefined, undefined, ctx)
      assert.equal(fs.readFileSync(path.join(root, 'chapter.md'), 'utf8'), evidence)
    }
    assert.equal(fs.readFileSync(path.join(root, '.Qings/vfs/memory/probe.md'), 'utf8'), '权限验证记忆')
    policyTurn.finish('completed')
    assert.ok(runtime.getTurnChangeSummary(root, 'policy-probe').files.some(file => file.path === '/memory/probe.md'), 'Configured writes must retain parent change capture')
    fs.unlinkSync(policyFile)
    assert.ok(!runtime.createSubagentTool({ root, model, tools: schemas, context: queryContext, onUsage: () => {} }).parameters.properties.agent.description.includes(policyRole))
    // Parent AgentSession executes the same official tool and retains child errors as native tool errors.
    let childFailed=false
    const parentModel=await projectModelFixture(fixture.descriptor, (c,options) => {
      if(options.cacheRetention==='none')return fixture.stream(fixture.assistant('',{stopReason:'error',errorMessage:'child failed'}))
      const result=c.messages.find(m=>m.role==='toolResult'&&m.toolName==='subagent')
      if(result){childFailed=result.isError;assert.ok(/<qings_subagent>\n<error[^>]+>child failed/.test(result.content[0].text));assert.equal(result.details.receipt.ok,false);return fixture.stream(fixture.assistant('报告子任务失败'))}
      return fixture.stream(fixture.assistant('',{stopReason:'toolUse',content:[{type:'toolCall',id:'delegate',name:'subagent',arguments:{agent:queryRole,task:'阅读指定章节'}}]}))
    })
    let total=0
    const { SessionManager } = await import('@earendil-works/pi-coding-agent')
    const parentManager=SessionManager.inMemory(root)
    const delegate=runtime.createSubagentTool({root,model:parentModel,tools:schemas,context:queryContext,onUsage:u=>{total+=u.usage.totalTokens;for(const item of u.stages)parentManager.appendUsage(item.stage,fixture.descriptor.provider,fixture.descriptor.id,item.usage)}})
    const parent=await runtime.runPiSession(parentModel,'小说助手',{role:'user',content:'root',timestamp:Date.now()},[],undefined,undefined,{cwd:root,sessionManager:parentManager,extraTools:[delegate],onUsage:u=>{total+=u.usage.totalTokens}})
    assert.ok(childFailed);assert.equal(total,36)
    assert.equal(runtime.projectPiSession(parentManager,'parent',root).usage.usage.totalTokens,36,'Failed child usage disappeared from native session projection')
    assert.equal(parentManager.getEntries().filter(e=>e.type==='usage').length,1)
    assert.ok(parent.messages.some(m=>m.role==='toolResult'&&m.toolName==='subagent'&&m.isError))
    // A stopped parent waits for the real CLI child, including its subsequent tools/model calls.
    let childStarted, releaseChild, parentCalls = 0, childCalls = 0
    const childReady = new Promise(resolve => { childStarted = resolve })
    const childGate = new Promise(resolve => { releaseChild = resolve })
    const stop = new AbortController()
    const waitingModel = await projectModelFixture(fixture.descriptor, (c, options) => {
      if (options.cacheRetention === 'none') {
        childCalls++
        if (childCalls === 1) {
          childStarted()
          const response = createAssistantMessageEventStream()
          void childGate.then(async () => {
            assert.equal(options.signal.aborted, false, 'Parent stop killed child model')
            const stream = fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'child-read', name: 'read', arguments: { requests: [{ path: '/fiction/chapter.md' }] } }] }))
            for await (const event of stream) response.push(event)
            response.end(await stream.result())
          })
          return response
        }
        return fixture.stream(fixture.assistant('子任务完整完成'))
      }
      parentCalls++
      return fixture.stream(fixture.assistant('', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'waiting-child', name: 'subagent', arguments: { agent: queryRole, task: '核对原文' } }] }))
    })
    const waitingTool = runtime.createSubagentTool({ root, model: waitingModel, tools: schemas, context: queryContext, onUsage: () => {} })
    const waiting = runtime.runPiSession(waitingModel, '', { role: 'user', content: 'wait', timestamp: Date.now() }, [], undefined, stop.signal, { cwd: root, extraTools: [waitingTool] })
    await childReady
    stop.abort()
    releaseChild()
    const waited = await waiting
    assert.equal(parentCalls, 1)
    assert.equal(childCalls, 2)
    const childReceipt = waited.messages.find(m => m.role === 'toolResult' && m.toolCallId === 'waiting-child')
    assert.equal(childReceipt.isError, false)
    assert.equal(childReceipt.details.receipt.data.report, '子任务完整完成')
    await verifyAuxiliaryDelegation(runtime, root, queryRole)
    console.log('Verified discovered Pi CLI roles, Markdown-only policy changes, source reports, permission intersection, no built-in fallback, configured memory writes, isolation, usage and stopping. Scripted models do not evaluate understanding or citation quality.')
  } finally {await fs.promises.rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:100});await fs.promises.rm(aiFixture,{recursive:true,force:true,maxRetries:20,retryDelay:100});fs.rmSync(artifact,{force:true})}
}

async function verifyAuxiliaryDelegation(runtime, root, role) {
  const calls = []
  const server = createServer(async (request, response) => {
    let content = ''
    for await (const chunk of request) content += chunk
    const { model, messages } = JSON.parse(content)
    const toolResult = messages.find(message => message.role === 'tool')
    calls.push({ model, toolResult })
    if (model === 'first' && toolResult) {
      response.writeHead(503, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Fixture service unavailable' } }))
      return
    }
    const tool = model === 'main' && !toolResult
      ? { name: 'subagent', arguments: { agent: role, task: '核对原文' } }
      : model === 'first' ? { name: 'read', arguments: { requests: [{ path: '/fiction/chapter.md' }] } } : undefined
    const delta = tool ? { tool_calls: [{ index: 0, id: `call_${tool.name}`, type: 'function', function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] }
      : { content: model === 'second' ? '辅助模型核对完成' : '主模型总结完成' }
    const envelope = { id: `fixture-${calls.length}`, object: 'chat.completion.chunk', model, created: 1 }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.write(`data: ${JSON.stringify({ ...envelope, choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`)
    response.end(`data: ${JSON.stringify({ ...envelope, choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
    for (const [provider, ids] of [['main-fixture', ['main']], ['aux-fixture', ['first', 'second']]]) {
      await runtime.updateModelConfig(root, provider, { api: 'openai-completions', baseUrl, models: ids.map(id => ({ id })) })
      assert.equal(runtime.setApiKey(provider, 'fixture-key', root, baseUrl).ok, true)
    }
    runtime.saveAISettings(root, { defaultProvider: 'main-fixture', defaultModel: 'main',
      selectedModels: { 'main-fixture': ['main'], 'aux-fixture': ['first', 'second'] },
      auxiliaryModels: ['first', 'second'].map(model => ({ provider: 'aux-fixture', model })) })
    runtime.initPromptLoader(process.cwd())
    const usage = []
    const result = await runtime.chat(root, { provider: 'main-fixture', model: 'main', sessionId: 'auxiliary-check',
      userMessageId: 'request', requestId: 'auxiliary-check', input: { content: '核对原文' }, stream: false }, () => {},
    (_id, report, model) => usage.push({ ...model, tokens: report.usage.totalTokens }))
    assert.equal(result.error, undefined)
    assert.deepEqual(calls.map(call => call.model), ['main', 'first', 'first', 'first', 'second', 'main'])
    assert.match(calls[2].toolResult?.content, /<qings_read>.*\/fiction\/chapter\.md/s)
    assert.deepEqual(calls[2].toolResult, calls[3].toolResult)
    assert.deepEqual(calls[2].toolResult, calls[4].toolResult, 'Failover lost the tool result from the ongoing task')
    assert.match(JSON.stringify(calls.at(-1).toolResult), /辅助模型核对完成/)
    assert.deepEqual(usage, [{ provider: 'main-fixture', model: 'main', tokens: 24 },
      { provider: 'aux-fixture', model: 'first', tokens: 12 }, { provider: 'aux-fixture', model: 'second', tokens: 12 }])
    assert.equal(result.response.usage.usage.totalTokens, 48)
    const session = await runtime.ConversationSession.open(root, 'auxiliary-check')
    const delegation = (await session.load()).messages.find(message => message.role === 'tool' && message.toolName === 'subagent')
    assert.deepEqual(delegation.subagentModel, { provider: 'aux-fixture', model: 'second' })
    assert.deepEqual(session.manager.getEntries().filter(entry => entry.type === 'usage').map(entry => [entry.provider, entry.model, entry.usage.totalTokens]),
      [['aux-fixture', 'first', 12], ['aux-fixture', 'first', 0], ['aux-fixture', 'first', 0], ['aux-fixture', 'second', 12]])
    console.log('Verified actual Pi CLI auxiliary failover after a tool call, native usage attribution and separate project ledger totals.')
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}
main().then(()=>{clearTimeout(timer);app.exit(0)},error=>{console.error(error);clearTimeout(timer);app.exit(1)})
