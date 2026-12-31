const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { parseArgs } = require('node:util')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

// Opt-in, loopback-only model evaluation on synthetic projects. No author data or keys.
async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    help: { type: 'boolean', default: false },
    cold: { type: 'boolean', default: false },
    'baseline-dir': { type: 'string' },
    suite: { type: 'string', default: 'memory' },
  } })
  const { suite } = values
  assert.ok(['memory', 'skill-routing'].includes(suite), 'Unknown evaluation suite')
  if (values.help) {
    console.log(`Set QINGS_MEMORY_EVAL_URL (loopback /v1 URL) and QINGS_MEMORY_EVAL_MODEL. Optional positional case id and --baseline-dir DIR containing prompts/ and ai/ snapshots. Without a baseline, evaluates current resources only. Use --cold with a single memory case to run its final request without prior learning or seeded memory. Writes traces to out/verification/${suite}; score with scripts/fixtures/${suite}/rubric.md. No automatic semantic pass/fail.`)
    return
  }
  const endpoint = process.env.QINGS_MEMORY_EVAL_URL, modelId = process.env.QINGS_MEMORY_EVAL_MODEL
  if (!endpoint || !modelId) throw new Error('Explicit local evaluation endpoint and model are required; use --help.')
  const url = new URL(endpoint)
  assert.ok(['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Evaluation only accepts a loopback endpoint')
  assert.ok(!url.username && !url.password && !url.search && !url.hash, 'Endpoint must not contain credentials or query parameters')
  const repo = path.resolve(__dirname, '..')
  const allCases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', suite, 'inputs.json'), 'utf8'))
  assert.ok(positionals.length <= 1, 'Provide at most one case id')
  const selected = positionals[0]
  let cases = selected ? allCases.filter(item => item.id === selected) : allCases
  assert.ok(cases.length, 'Unknown case id')
  if (values.cold) {
    const [item] = cases
    const recall = item.retest ?? item.recall
    assert.ok(suite === 'memory' && selected && recall, 'Cold control requires a single memory case with a recall request')
    cases = [{ id: item.id + '-cold', fiction: item.fiction, messages: [], recall, memoryAction: 'none' }]
  }
  // Compare complete resources: replacing one paragraph can leave conflicting
  // authorization and Skill instructions from another policy in the same run.
  const variant = (directory, aiDirectory) => ({
    prompt: fs.readFileSync(path.join(directory, 'prompts/main-agent.md'), 'utf8'),
    memoryPrompt: suite === 'memory' && fs.existsSync(path.join(directory, 'prompts/memory-agent.md'))
      ? fs.readFileSync(path.join(directory, 'prompts/memory-agent.md'), 'utf8') : undefined,
    aiDirectory,
  })
  const variants = {
    ...(values['baseline-dir'] ? { before: variant(path.resolve(values['baseline-dir']), path.resolve(values['baseline-dir'], 'ai')) } : {}),
    after: variant(repo, path.join(repo, 'resources/ai')),
  }
  if (suite === 'memory') assert.ok(variants.after.memoryPrompt, 'Missing current memory-agent prompt')
  for (const resource of Object.values(variants)) {
    for (const entry of ['skills', 'runtime.yaml', 'tools.yaml', 'tool-descriptions', 'vfs/.directory.md']) {
      assert.ok(fs.existsSync(path.join(resource.aiDirectory, entry)), 'Incomplete AI snapshot: ' + entry)
    }
  }
  const { streamSimple } = await import('@earendil-works/pi-ai/api/openai-completions')
  const fixture = await modelFixture()
  const descriptor = { ...fixture.descriptor, id: modelId, name: modelId, provider: 'memory-evaluation', baseUrl: url.href, input: ['text'], contextWindow: 128000, maxTokens: 4096 }
  let requests = 0
  globalThis.__qingsMemoryEvalModel = await projectModelFixture(descriptor, (context, options) => {
    if (++requests > 24) throw new Error('Evaluation turn exceeded its model request budget')
    return streamSimple(descriptor, context, { ...options, apiKey: 'local-evaluation', temperature: 0, maxTokens: 4096, timeoutMs: 30000 })
  })
  const resolver = 'export const resolveClientConfig = async () => globalThis.__qingsMemoryEvalModel;'
  const runtime = await loadPiFixture(`
    export { chat, abortChat } from './src/main/llm/conversation/chat-run'
    export { readMemoryWork } from './src/main/project/memory-work-store'
    export { waitForBackgroundMemory, cancelBackgroundMemory } from './src/main/llm/conversation/background-memory'
    export { patchAISettings } from './src/main/project/ai-settings-store'
    export { ConversationSession, releaseProjectConversations } from './src/main/llm/conversation/conversation-session'
    export { initPromptLoader } from './src/main/llm/prompt-loader'
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'
    export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry'
    export { editMemory } from './src/main/project/memory-service'
    export { configureProjectVfs, getProjectVfs } from './src/main/project/project-vfs'
    export { readTurnChanges } from './src/main/project/turn-change-store'
  `, 'memory-evaluation', {
    '../models/model-resolver': resolver,
    './model-resolver': resolver,
  })
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-agent-eval-'))
  const reports = path.join(repo, 'out/verification', suite)
  fs.mkdirSync(reports, { recursive: true })
  const reportDir = fs.mkdtempSync(path.join(reports, new Date().toISOString().replace(/[:.]/g, '-') + '-'))
  for (const [name, resource] of Object.entries(variants)) {
    const captured = path.join(reportDir, 'resources', name)
    fs.mkdirSync(path.join(captured, 'prompts'), { recursive: true })
    fs.writeFileSync(path.join(captured, 'prompts/main-agent.md'), resource.prompt)
    if (resource.memoryPrompt) fs.writeFileSync(path.join(captured, 'prompts/memory-agent.md'), resource.memoryPrompt)
    fs.cpSync(resource.aiDirectory, path.join(captured, 'ai'), { recursive: true })
    resource.aiDirectory = path.join(captured, 'ai')
  }
  const snapshot = pool => pool.query('/memory', async tx => {
    const topics = {}
    for await (const entry of tx.walk('/memory')) {
      if (entry.kind === 'file') topics[entry.path] = entry.content
    }
    return topics
  })
  let failures = 0
  try {
    for (const item of cases) for (const [variant, resource] of Object.entries(variants)) {
      const { prompt, aiDirectory } = resource
      runtime.initializeRuntimeConfiguration(aiDirectory)
      runtime.configureProjectVfs(aiDirectory)
      runtime.initializeToolRegistryConfiguration(aiDirectory)
      const root = path.join(sandbox, `${item.id}-${variant}`)
      fs.mkdirSync(root)
      runtime.initPromptLoader(path.dirname(aiDirectory))
      const backgroundMemory = Boolean(resource.memoryPrompt)
      if (backgroundMemory) runtime.patchAISettings(root, { defaultProvider: descriptor.provider, defaultModel: modelId, backgroundMemory })
      const pool = await runtime.getProjectVfs(root)
      await pool.transaction('/fiction', async tx => {
        for (const [name, content] of Object.entries(item.fiction ?? {})) {
          assert.ok(/^[\w-]+\.md$/.test(name), 'Fixture manuscript must be a root Markdown filename')
          const address = '/fiction/' + name
          await tx.declare(address, 'file')
          await tx.edit(address, content)
        }
      })
      if (item.memory) await runtime.editMemory(root, Object.entries(item.memory).map(([address, content]) => ({ path: address, digest: null, content })))
      const memoryAction = !backgroundMemory && item.legacyAction ? item.legacyAction : item.memoryAction
      const evidence = { id: item.id, variant, model: modelId, endpoint: url.origin, prompt, aiDirectory, backgroundMemory, memoryAction, initial: await snapshot(pool), turns: [] }
      const turn = async (sessionId, content, number) => {
        requests = 0
        const requestId = `${item.id}-${variant}-${number}`, events = []
        const memoryUsage = [], memoryErrors = []
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          void runtime.abortChat(requestId)
          void runtime.cancelBackgroundMemory(root)
        }, 90000)
        try {
          const result = await runtime.chat(root, { sessionId, userMessageId: requestId, requestId, model: modelId, provider: descriptor.provider, systemPromptName: 'main-agent', stream: false, input: { content } },
            (channel, payload) => events.push({ channel, payload }), undefined, backgroundMemory ? {
              onUsage: (usage, model) => memoryUsage.push({ usage, model }),
              onError: message => memoryErrors.push(message),
            } : undefined)
          await runtime.waitForBackgroundMemory(root)
          const owner = await runtime.ConversationSession.open(root, sessionId)
          const projection = await owner.load()
          evidence.turns.push({ sessionId, input: content, response: result.response, error: result.error, runStatus: projection.runStatus, messages: projection.messages, changes: runtime.readTurnChanges(root, requestId), events, requests, memoryUsage, memoryErrors, working: runtime.readMemoryWork(root).notes, memory: await snapshot(pool) })
          if (timedOut) throw new Error('Evaluation turn timed out')
          if (memoryErrors.length) throw new Error(memoryErrors.join('\n'))
          if (projection.runStatus !== 'completed') throw new Error(`Evaluation turn ended as ${projection.runStatus}`)
        } finally { clearTimeout(timer) }
      }
      try {
        for (const [number, message] of item.messages.entries()) await turn('learn', message, number)
        evidence.saved = await snapshot(pool)
        runtime.releaseProjectConversations(root)
        if (item.recall !== undefined) await turn('fresh-recall', item.recall, item.messages.length)
        if (item.correction) {
          await turn('fresh-recall', item.correction, evidence.turns.length)
          evidence.corrected = await snapshot(pool)
          runtime.releaseProjectConversations(root)
          await turn('after-correction', item.retest, evidence.turns.length)
        }
      } catch (error) { evidence.error = error.message; failures++ }
      finally {
        await runtime.cancelBackgroundMemory(root)
        runtime.releaseProjectConversations(root)
      }
      evidence.final = await snapshot(pool)
      fs.writeFileSync(path.join(reportDir, `${item.id}-${variant}.json`), JSON.stringify(evidence, null, 2))
      console.log(`${item.id}/${variant}: ${evidence.error ? 'incomplete' : 'recorded; semantic review required'}`)
    }
  } finally {
    delete globalThis.__qingsMemoryEvalModel
    assert.equal(path.dirname(sandbox), path.resolve(os.tmpdir()), 'Cleanup must stay in the temporary directory')
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
  console.log(`Evidence: ${reportDir}. This runner records behavior; score it with scripts/fixtures/${suite}/rubric.md.`)
  if (failures) process.exitCode = 1
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
