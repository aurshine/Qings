const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture, modelFixture, projectModelFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const model = await modelFixture()
  model.descriptor.contextWindow = 128000
  let write, fail = false
  globalThis.memoryModel = await projectModelFixture(model.descriptor, () => {
    if (fail) return model.stream(model.assistant('', { stopReason: 'error', errorMessage: 'failed turn' }))
    if (write) {
      const { target, content } = write
      write = undefined
      return model.stream(model.assistant('', { stopReason: 'toolUse', content: [
        { type: 'toolCall', id: 'write-' + target.split('/')[1], name: 'write', arguments: { mode: 'overwrite', path: target, content } },
      ] }))
    }
    return model.stream(model.assistant('交付轻小说场景'))
  })
  const runtime = await loadPiFixture(`
    export * from './src/main/llm/conversation/background-memory'
    export { chat } from './src/main/llm/conversation/chat-run'
    export { initPromptLoader } from './src/main/llm/prompt-loader'
    export { initializeRuntimeConfiguration } from './src/main/llm/runtime/runtime-config'
    export { initializeToolRegistryConfiguration } from './src/main/llm/registry/tool-registry'
    export { saveAISettings } from './src/main/project/ai-settings-store'
    export { getProjectVfs } from './src/main/project/project-vfs'
    export { recordTokenUsage, getTokenUsageRecords, releaseTokenUsageCache } from './src/main/project/token-usage-store'
  `, 'background-memory', {
    '../models/model-resolver': 'export const resolveClientConfig = async () => globalThis.memoryModel;',
    '../memory/learn': 'export const learnMemory = options => globalThis.learn(options);',
  })
  runtime.initPromptLoader(path.resolve(__dirname, '..'))
  runtime.initializeRuntimeConfiguration(path.resolve(__dirname, '../resources/ai'))
  runtime.initializeToolRegistryConfiguration(path.resolve(__dirname, '../resources/ai'))
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-memory-'))
  const learned = [], errors = []
  let gate
  globalThis.learn = async options => {
    learned.push(options)
    if (gate) await gate(options.signal)
    options.signal.throwIfAborted()
    if (options.requestId === 'bad') throw new Error('model failed')
    options.onUsage({ usage: model.usage, stages: [] }, options.fallback)
    return options.notes
  }
  let call = 0
  const chat = (requestId, text, sessionId = 'novel') => runtime.chat(root, {
    projectPath: root, sessionId, requestId, userMessageId: requestId, provider: 'fixture', model: 'fixture',
    inputMetadata: { sourceText: text }, input: { content: text + '\n嵌入的引用不能冒充作者意见' },
    systemPromptName: 'main-agent', stream: false,
  }, () => {}, undefined, {
    onError: message => errors.push(message),
    onUsage: (usage, identity) => runtime.recordTokenUsage(root, { id: 'memory:' + ++call,
      occurredAt: Date.now(), source: 'memory', usage, ...identity }),
  })
  const wait = () => runtime.waitForBackgroundMemory(root)
  try {
    const pool = await runtime.getProjectVfs(root)
    await pool.transaction('/fiction', tx => tx.declare('/fiction/chapter.md', 'file'))
    assert.ok(!(await chat('off', '未开启时的材料')).error)
    assert.equal(learned.length, 0)
    runtime.saveAISettings(root, { defaultProvider: 'fixture', defaultModel: 'fixture', backgroundMemory: true })
    const context = (...texts) => runtime.memoryContext(root, { getBranch: () => texts.flatMap((text, i) => [
      { type: 'custom', customType: 'qings.input', data: { requestId: 'context', sourceText: text } },
      { type: 'message', id: String(i), message: { role: 'user', content: text } },
    ]) }, 'context')
    assert.deepEqual(context('这段可以记住。', '先不要保存任何记忆。'), [], 'A delivered correction must veto learning')
    assert.deepEqual(context('Do not store this conversation.'), [])
    assert.deepEqual(context('请不要将此内容写进长期记忆。'), [])
    assert.deepEqual(context('字'.repeat(12_001)), [])
    assert.equal(context('不要把人物说话前的犹豫全部删掉。')[0].role, 'user')
    write = { target: '/fiction/chapter.md', content: '少女把钥匙藏进袖口。' }
    const result = await chat('draft', '帮我写一段告别')
    assert.ok(!result.error, JSON.stringify(result.error))
    await chat('feedback', '好，告别时我喜欢用小动作掩饰情绪。')
    assert.equal(learned.length, 0)
    const workFile = path.join(root, 'pi', 'memory-work.json')
    assert.ok(!fs.readFileSync(workFile, 'utf8').includes('小动作'))
    await wait()
    assert.deepEqual(learned.map(task => task.requestId), ['feedback'])
    assert.deepEqual(learned[0].messages.filter(m => m.current).map(m => m.turn), ['draft', 'feedback'])
    assert.ok(learned[0].messages.some(message => !message.current && message.role === 'assistant'
      && message.text.includes('/fiction/chapter.md') && message.text.includes('袖口')))
    assert.ok(!JSON.stringify(learned[0].messages).includes('引用不能冒充'))
    runtime.releaseTokenUsageCache(root)
    assert.deepEqual(runtime.getTokenUsageRecords(root).map(item => item.source), ['memory'])
    await chat('private', '只读分析，不保存。')
    await chat('fresh', '新的场景')
    await wait()
    assert.equal(learned.length, 2)
    assert.ok(learned[1].messages.every(message => message.current))
    fail = true
    assert.ok((await chat('failed', '失败轮')).error)
    fail = false
    await chat('bad', '后台模型失败')
    await wait()
    await chat('recover', '下一次')
    await wait()
    assert.equal(errors.length, 1)
    assert.deepEqual(learned.slice(2).map(task => task.requestId), ['bad', 'recover'])
    const started = Promise.withResolvers()
    gate = signal => new Promise(resolve => {
      started.resolve()
      signal.addEventListener('abort', resolve, { once: true })
    })
    await chat('blocked', '尚未返回的后台任务')
    void wait()
    await started.promise
    await chat('queued', '排队的其他会话', 'other')
    write = { target: '/memory/memory.md', content: '作者明确指定的记忆' }
    const manual = await chat('manual', '以后画立绘都照这套来，劳驾把这条收进咱们的长期约定里。')
    assert.ok(!manual.error, JSON.stringify(manual.error))
    const brief = await pool.query('/memory/memory.md', tx => tx.snapshot('/memory/memory.md'))
    assert.equal(brief.content, '作者明确指定的记忆', 'Main Agent memory writes must not depend on keywords')
    assert.equal(learned.at(-1).signal.aborted, true)
    await wait()
    assert.equal(learned.at(-1).requestId, 'blocked')
    assert.equal(errors.length, 1)
    gate = undefined
    await chat('after', '重新学习')
    await wait()
    assert.equal(learned.at(-1).requestId, 'after')
    assert.ok(learned.at(-1).messages.every(message => message.current))
    assert.deepEqual(JSON.parse(fs.readFileSync(workFile, 'utf8')), {
      pending: [], notes: [], stats: { lastLearned: runtime.getMemoryStatus(root).lastLearned, count: runtime.getMemoryStatus(root).today },
    })
    await chat('restore', '恢复未处理轮次')
    await runtime.cancelBackgroundMemory(root)
    assert.ok(fs.existsSync(workFile))
    runtime.resumeBackgroundMemory(root, learned.at(-1))
    await wait()
    assert.equal(learned.at(-1).requestId, 'restore')
    await chat('switch', '转到其他会话')
    await chat('next', '另一会话', 'different')
    assert.equal(learned.at(-1).requestId, 'switch')
    await wait()
    assert.equal(learned.at(-1).requestId, 'next')
    const boundary = Promise.withResolvers()
    gate = () => boundary.resolve()
    await chat('threshold', '字'.repeat(12000), 'long')
    await boundary.promise
    await wait()
    assert.equal(learned.at(-1).requestId, 'threshold')
    gate = undefined
    await chat('discard', '旧分支', 'long')
    await runtime.forgetSessionMemory(root, 'long')
    await wait()
    assert.equal(learned.at(-1).requestId, 'threshold')
    assert.deepEqual(JSON.parse(fs.readFileSync(workFile, 'utf8')), {
      pending: [], notes: [], stats: { lastLearned: runtime.getMemoryStatus(root).lastLearned, count: runtime.getMemoryStatus(root).today },
    })
    const nativeTimeout = globalThis.setTimeout
    let idle
    const observed = Promise.withResolvers()
    gate = () => observed.resolve()
    try {
      globalThis.setTimeout = (fn, ms, ...args) => {
        if (ms === 300000) idle = fn
        return nativeTimeout(fn, ms, ...args)
      }
      await chat('idle', '休息一会儿', 'long')
      assert.equal(learned.at(-1).requestId, 'threshold')
      idle()
      await observed.promise
      await wait()
      assert.equal(learned.at(-1).requestId, 'idle')
    } finally {
      globalThis.setTimeout = nativeTimeout
      gate = undefined
    }
    const custom = { frequency: 'custom', custom: { minutes: 7, turns: 3, characters: 12000 }, onSessionChange: false }
    runtime.updateMemorySchedule(root, custom)
    await chat('manual1', '一轮', 'long')
    await chat('manual2', '另一轮', 'another')
    assert.equal(runtime.getMemoryStatus(root).pending, 2)
    assert.equal(learned.at(-1).requestId, 'idle')
    const before = learned.length
    assert.equal(runtime.learnNow(root).running, true)
    runtime.learnNow(root)
    await wait()
    assert.deepEqual(learned.slice(before).map(t => t.requestId), ['manual1', 'manual2'])
    assert.equal(runtime.getMemoryStatus(root).pending, 0)
    await chat('change', '更新频率', 'another')
    runtime.updateMemorySchedule(root, { ...custom, custom: { ...custom.custom, turns: 1 } })
    assert.equal(runtime.getMemoryStatus(root).running, true)
    await wait()
    assert.equal(learned.at(-1).requestId, 'change')
    runtime.updateMemorySchedule(root, custom)
    await chat('disabled', '关闭前', 'long')
    await runtime.cancelBackgroundMemory(root, true)
    assert.ok(!fs.existsSync(workFile))
    assert.equal(errors.length, 1)
    console.log('Background memory scheduling, context, cancellation and usage verified.')
  } finally {
    await runtime.cancelAllBackgroundMemory()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

const timeout = setTimeout(() => { throw new Error('Background memory verification timed out') }, 60_000)
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearTimeout(timeout))
