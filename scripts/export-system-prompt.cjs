const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

// Capture the production chat -> AgentSession request with an offline model.
// All project writes and session persistence are confined to a disposable mock project.
async function main() {
  const { values } = parseArgs({ options: {
    out: { type: 'string', default: 'out/prompt-export' },
    'project-name': { type: 'string', default: 'Mock writing project' },
    'active-file': { type: 'string', default: '' },
    'memory-file': { type: 'string' },
    input: { type: 'string', default: 'hello' },
    help: { type: 'boolean', default: false },
  } })
  if (values.help) {
    console.log('node scripts/export-system-prompt.cjs [--out DIR] [--project-name NAME] [--active-file RELATIVE_PATH] [--memory-file FILE] [--input TEXT]\nExports an offline mock request; defaults to empty project memory and bundled Skills. Sizes are characters/bytes, not token counts.')
    return
  }
  const activeFile = values['active-file']
  if (activeFile && (path.isAbsolute(activeFile) || activeFile.includes('\\') || activeFile.includes(':') || activeFile.split('/').some(part => !part || part === '.' || part === '..'))) {
    throw new Error('--active-file must be a project-relative path using / without traversal')
  }
  const memory = values['memory-file'] ? fs.readFileSync(path.resolve(values['memory-file']), 'utf8') : ''
  const pi = await import('@earendil-works/pi-ai')
  const fixture = await modelFixture()
  fixture.descriptor.contextWindow = 128000
  let captured, calls = 0
  globalThis.__qingsFixtureModel = await projectModelFixture(fixture.descriptor, context => {
    calls += 1
    captured = structuredClone(context)
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
    return fixture.stream(fixture.assistant('Offline prompt export completed.', { usage }))
  })
  const runtime = await loadPiFixture(`
    export { initPromptLoader } from './src/main/llm/prompt-loader';
    export { chat } from './src/main/llm/conversation';
    export { ConversationSession } from './src/main/llm/conversation/conversation-session';
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config';
    export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry';
    export { setProjectName } from './src/main/project/project-ui-state-store';
    export { mountProjectResources } from './src/main/project/project-lifecycle';
    export { configureProjectVfs } from './src/main/project/project-vfs';
    export { readMemoryForPrompt, readCreativeMemory, saveCreativeMemory } from './src/main/project/memory-service';
  `, 'prompt-export', {
    '../models/model-resolver': 'export const resolveClientConfig = async () => globalThis.__qingsFixtureModel;',
  })
  const repository = path.resolve(__dirname, '..')
  runtime.initPromptLoader(repository)
  runtime.configureProjectVfs(path.join(repository, 'resources/ai'))
  runtime.initializeRuntimeConfiguration(path.join(repository, 'resources/ai'))
  runtime.initializeToolRegistryConfiguration(path.join(repository, 'resources/ai'))
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-prompt-export-'))
  const root = path.join(temporary, 'project')
  fs.mkdirSync(root)
  try {
    runtime.setProjectName(root, values['project-name'])
    await runtime.mountProjectResources(root)
    if (memory) {
      await runtime.readMemoryForPrompt(root)
      const current = await runtime.readCreativeMemory(root)
      await runtime.saveCreativeMemory(root, current.path, memory, current.digest)
    }
    const result = await runtime.chat(root, {
      sessionId: 'prompt-export', userMessageId: 'mock-user', requestId: 'mock-export',
      model: 'fixture', provider: 'fixture', systemPromptName: 'main-agent', stream: false,
      input: { content: values.input },
      ...(activeFile ? { activeFilePath: `/fiction/${activeFile}` } : {}),
    }, () => {})
    assert.equal(result.error, undefined, JSON.stringify(result.error))
    assert.equal(calls, 1, 'Mock export must capture exactly one model request')
    const systemPrompt = pi.getCurrentSystemPrompt(captured.messages)
    const tools = pi.getCurrentTools(captured.messages)
    assert(systemPrompt.includes('<runtime_context'), 'The project environment is missing from the captured request')
    assert.match(systemPrompt, /<cwd>\n\/\n<\/cwd>/)
    assert(!systemPrompt.includes(root.replace(/\\/g, '/')))
    assert(tools.length > 0, 'The captured request must contain configured tools')
    assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length, 'The request contains duplicate tool declarations')
    const output = path.resolve(values.out)
    fs.mkdirSync(output, { recursive: true })
    const toolsText = JSON.stringify(tools, null, 2)
    const size = text => ({ characters: [...text].length, utf8Bytes: Buffer.byteLength(text, 'utf8') })
    fs.writeFileSync(path.join(output, 'system-prompt.txt'), systemPrompt, 'utf8')
    fs.writeFileSync(path.join(output, 'tools.json'), `${toolsText}\n`, 'utf8')
    fs.writeFileSync(path.join(output, 'request-context.json'), `${JSON.stringify(captured, null, 2)}\n`, 'utf8')
    const summary = {
      mode: 'offline-mock', appVersion: require('../package.json').appVersion,
      projectName: values['project-name'], activeFile, memorySource: values['memory-file'] ?? null,
      projectSkills: 'Bundled Skills only; no real project or previous conversation is loaded.',
      modelCalls: calls, actualTokenUsage: 0,
      sizesAreNotTokenCounts: true, systemPrompt: size(systemPrompt), tools: size(toolsText),
      toolCount: tools.length, toolNames: tools.map(tool => tool.name),
      toolSizes: tools.map(tool => ({ name: tool.name, ...size(JSON.stringify(tool)) })),
      note: 'Request context is the native Pi model boundary, not provider-specific HTTP JSON. Cwd is the disposable mock directory; Skill locations come from this checkout.',
    }
    fs.writeFileSync(path.join(output, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
    fs.writeFileSync(path.join(output, 'full-prompt.md'), `# Offline mock prompt export\n\nThis is a new mock conversation using bundled Skills. Project memory is empty unless --memory-file was supplied. Tool definitions are a separate model input, included below for inspection. Character and byte sizes are not token counts.\n\n## System prompt\n\n${systemPrompt}\n\n## Tool definitions\n\n\`\`\`json\n${toolsText}\n\`\`\`\n`, 'utf8')
    console.log(`Exported to ${output}\nSystem prompt: ${summary.systemPrompt.characters} characters\nTools: ${tools.length}, ${summary.tools.characters} characters\nActual model token usage: 0`)
  } finally {
    const owner = await runtime.ConversationSession.open(root, 'prompt-export')
    owner.releaseRuntime()
    delete globalThis.__qingsFixtureModel
    const resolved = fs.realpathSync(temporary)
    assert.equal(path.dirname(resolved).toLowerCase(), fs.realpathSync(os.tmpdir()).toLowerCase())
    assert.ok(path.basename(resolved).startsWith('qings-prompt-export-'))
    fs.rmSync(resolved, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
