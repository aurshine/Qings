const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parse, stringify } = require('yaml')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-llm-config-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-llm-other-'))
  globalThis.__llmUserData = other
  const originalOffline = process.env.PI_OFFLINE
  process.env.PI_OFFLINE = '1'
  try {
    const api = await loadPiFixture(`
      export { setApiKey, getApiKey, deleteApiKey } from './src/main/desktop/secretStore';
      export { readAISettings, patchAISettings } from './src/main/project/ai-settings-store';
      export { readLLMConfig } from './src/main/project/llm-config-store';
      export { updateModelConfig } from './src/main/project/model-config-store';
      export { getModelCatalog, createProjectModelRuntime } from './src/main/llm/models/project-model-runtime';
      export { resolveClientConfig } from './src/main/llm/models/model-resolver';
    `, 'llm-config', { electron: `export const app = { getPath: () => globalThis.__llmUserData }; export const safeStorage = { isEncryptionAvailable: () => { throw new Error('API keys must not use OS encryption'); } }; export const net = {};` })
    const file = path.join(root, '.llm.yaml')
    await api.patchAISettings(root, { defaultProvider: 'deepseek', defaultModel: 'deepseek-flash', selectedModels: { deepseek: ['deepseek-flash'] } })
    assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).llm, [], 'Unconfigured providers must not persist')
    for (const legacy of ['models.json', 'settings.json', 'model-selection.json']) {
      assert(!fs.existsSync(path.join(root, 'pi', legacy)), `Saving must not create ${legacy}`)
    }
    assert.equal(api.setApiKey('deepseek', 'fixture-key', root, 'https://api.deepseek.com').ok, true)
    await api.patchAISettings(root, { defaultProvider: 'deepseek', defaultModel: 'deepseek-flash', selectedModels: { deepseek: ['deepseek-flash'] } })
    assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).llm, [{ provider: 'deepseek', API_KEY: 'fixture-key', url: 'https://api.deepseek.com', models: ['deepseek-flash'] }])
    assert.equal(api.getApiKey('deepseek', other).key, '')
    const read = fs.readFileSync
    let yamlReads = 0
    fs.readFileSync = function (target, ...args) {
      if (target === file) yamlReads++
      return read.call(this, target, ...args)
    }
    let catalog
    try { catalog = await api.getModelCatalog(root) }
    finally { fs.readFileSync = read }
    console.log(`Catalog refresh: ${yamlReads} YAML reads for ${catalog.length} providers`)
    assert(yamlReads > 0 && yamlReads < catalog.length, 'Catalog must not reparse YAML per provider')
    const provider = catalog.find(entry => entry.id === 'deepseek')
    assert.equal(provider.configured, true)
    assert(catalog.every(entry => !Object.hasOwn(entry, 'selectedModels')), 'Selection belongs to AI settings only')
    assert(!JSON.stringify(catalog).includes('fixture-key'), 'Catalog must not expose credentials')
    assert.deepEqual(api.readAISettings(root).selectedModels.deepseek, ['deepseek-flash'])
    assert.deepEqual(api.readAISettings(root).auxiliaryModels, [])
    assert.equal(api.readAISettings(root).backgroundMemory, false)
    api.patchAISettings(root, { backgroundMemory: true })
    assert.throws(() => api.patchAISettings(root, { backgroundMemory: 'yes' }), /后台记忆开关无效/)
    assert.equal(api.readAISettings(other).backgroundMemory, false)
    const auxiliaryModels = [
      { provider: 'deepseek', model: 'deepseek-flash' },
      { provider: 'custom', model: 'deepseek-flash' },
    ]
    api.patchAISettings(root, { auxiliaryModels })
    assert.equal(api.readAISettings(root).backgroundMemory, true)
    assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).settings.auxiliaryModels, auxiliaryModels)
    assert.deepEqual(api.readAISettings(other).auxiliaryModels, [], 'Auxiliary models must be scoped to the project')
    const memorySchedule = { frequency: 'high' }
    assert.throws(() => api.patchAISettings(root, { themeId: 'x' }), /字段无效/)
    assert.throws(() => api.patchAISettings(root, { defaultModel: 123 }), /默认模型配置无效/)
    assert.deepEqual(api.readAISettings(root).selectedModels.deepseek, ['deepseek-flash'])
    const originalConfig = fs.readFileSync(file, 'utf8')
    const previous = parse(originalConfig)
    for (const frequency of ['custom', 'high']) {
      previous.settings.memorySchedule = { frequency, custom: { minutes: 11, turns: 9, characters: 3200 }, onSessionChange: false }
      const oldConfig = stringify(previous)
      fs.writeFileSync(file, oldConfig)
      assert.throws(() => api.readAISettings(root), /配置无效/)
      assert.throws(() => api.patchAISettings(root, { backgroundMemory: true }), /配置无效/)
      assert.equal(fs.readFileSync(file, 'utf8'), oldConfig, 'Application must not migrate old settings')
    }
    fs.writeFileSync(file, originalConfig)
    const auxiliaryTasks = { memory: { independent: true, models: [{ ...auxiliaryModels[0], effort: 'high' }] } }
    api.patchAISettings(root, { memorySchedule, auxiliaryTasks })
    assert.deepEqual(api.readAISettings(root).memorySchedule, memorySchedule)
    assert.deepEqual(api.readAISettings(root).auxiliaryTasks, auxiliaryTasks)
    assert.deepEqual(api.readAISettings(other).auxiliaryTasks, {})
    for (const frequency of ['custom', 'invalid', null]) {
      assert.throws(() => api.patchAISettings(root, { memorySchedule: { frequency } }), /学习频率无效/)
    }
    assert.throws(() => api.patchAISettings(root, { auxiliaryTasks: { unknown: auxiliaryTasks.memory } }), /辅助任务配置无效/)
    for (const [invalid, error] of [
      [[{ ...auxiliaryModels[0], effort: 'invalid' }], /思考强度无效/],
      [[auxiliaryModels[0], auxiliaryModels[0]], /辅助模型不能重复/],
      [[{ provider: 'deepseek', model: ' ' }], /辅助模型必须包含/],
      [[{ ...auxiliaryModels[0], API_KEY: 'unexpected' }], /辅助模型必须包含/],
      [null, /辅助模型必须是列表/],
    ]) {
      assert.throws(() => api.patchAISettings(root, { auxiliaryModels: invalid }), error)
      assert.deepEqual(api.readAISettings(root).auxiliaryModels, auxiliaryModels)
    }

    const edited = parse(fs.readFileSync(file, 'utf8'))
    edited.llm[0].url = 'https://example.test/edited'
    edited.llm[0].models = ['deepseek-v4-pro']
    fs.writeFileSync(file, stringify(edited))
    const refreshed = (await api.getModelCatalog(root)).find(entry => entry.id === 'deepseek')
    assert.deepEqual(api.readAISettings(root).selectedModels.deepseek, ['deepseek-v4-pro'])
    assert.equal(refreshed.models.find(model => model.id === 'deepseek-flash').baseUrl, edited.llm[0].url)
    const resolved = await api.resolveClientConfig(root, { provider: 'deepseek', model: 'deepseek-flash' })
    assert.equal(resolved.model.baseUrl, edited.llm[0].url)
    assert.equal((await resolved.runtime.getAuth(resolved.model)).auth.apiKey, 'fixture-key')
    fs.writeFileSync(path.join(root, 'pi/models.json'), 'obsolete model configuration')
    fs.writeFileSync(path.join(root, 'pi/settings.json'), JSON.stringify({ defaultModel: 'obsolete-default' }))
    fs.writeFileSync(path.join(root, 'pi/model-selection.json'), JSON.stringify({ chatgpt: ['obsolete-selection'] }))
    assert.equal(api.readAISettings(root).defaultModel, 'deepseek-flash')
    assert.deepEqual(api.readAISettings(root).selectedModels.chatgpt, [])
    await api.updateModelConfig(root, 'deepseek', { models: [{ id: 'special', api: 'openai-completions', baseUrl: 'https://example.test/special' }] })
    assert.equal((await api.createProjectModelRuntime(root)).runtime.getModel('deepseek', 'special').baseUrl, 'https://example.test/special', 'Model-specific addresses must survive')
    const projection = path.join(root, 'pi/models-runtime.json')
    fs.writeFileSync(projection, '{}')
    assert.equal((await api.createProjectModelRuntime(root)).runtime.getModel('deepseek', 'special').baseUrl, 'https://example.test/special', 'The Pi JSON must be regenerated from YAML')
    const savedDefinitions = parse(fs.readFileSync(file, 'utf8')).providers
    assert.deepEqual(JSON.parse(fs.readFileSync(projection, 'utf8')), { providers: {
      ...savedDefinitions, deepseek: { ...savedDefinitions.deepseek, models: [{
        ...savedDefinitions.deepseek.models[0], reasoning: false,
        thinkingLevelMap: { off: null, minimal: null, low: null, medium: null, high: null, xhigh: null, max: null },
      }] },
    } }, 'The runtime projection must disable implicit levels while retaining other model fields')
    assert(!Object.hasOwn(savedDefinitions.deepseek.models[0], 'thinkingLevelMap'), 'Preparing the runtime must not rewrite project model settings')
    assert.equal(fs.readFileSync(path.join(root, 'pi/models.json'), 'utf8'), 'obsolete model configuration')

    await Promise.all([
      api.patchAISettings(root, { defaultProvider: 'deepseek', defaultModel: 'deepseek-flash', selectedModels: { deepseek: ['deepseek-flash'] } }),
      Promise.resolve().then(() => api.setApiKey('deepseek', 'replacement-key', root)),
      api.updateModelConfig(root, 'custom', { baseUrl: 'https://example.test/v1', api: 'openai-completions' }),
    ])
    assert.equal(api.getApiKey('deepseek', root).key, 'replacement-key')
    assert.deepEqual(api.readAISettings(root).selectedModels.deepseek, ['deepseek-flash'])
    assert(parse(fs.readFileSync(file, 'utf8')).providers.custom, 'Parallel saves must retain custom provider changes')
    assert.equal(api.deleteApiKey('deepseek', root), true)
    assert.deepEqual(api.readLLMConfig(root), [])
    assert.equal((await api.getModelCatalog(root)).find(entry => entry.id === 'deepseek').configured, false)
    await api.patchAISettings(root, { defaultProvider: 'deepseek', defaultModel: '', selectedModels: { deepseek: ['deepseek-flash'] } })
    assert.deepEqual(api.readLLMConfig(root), [], 'A stale settings save must not resurrect deleted keys')
    assert.deepEqual(api.readAISettings(root).auxiliaryModels, auxiliaryModels, 'Other settings saves must preserve the ordered list')
    api.patchAISettings(root, { auxiliaryModels: [] })
    assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).settings.auxiliaryModels, [])
    for (const invalid of [
      'llm: [secret-in-invalid-source: [',
      stringify({ llm: [{ ...edited.llm[0], API_KEY: '' }] }),
      stringify({ llm: [edited.llm[0], edited.llm[0]] }),
      stringify({ llm: [{ ...edited.llm[0], url: 'file:///tmp/key' }] }),
    ]) {
      fs.writeFileSync(file, invalid)
      assert.throws(() => api.readLLMConfig(root), /LLM 配置无效/)
      assert.equal(api.setApiKey('deepseek', 'new-key', root).ok, false)
      assert.equal(api.deleteApiKey('deepseek', root), false)
      assert.equal(fs.readFileSync(file, 'utf8'), invalid, 'Invalid files must remain untouched')
    }
    console.log('Verified plaintext YAML, key gating, persisted selection, catalog/request URLs, manual edits, model overrides, concurrent saves, deletion, isolation and corruption protection.')
  } finally {
    delete globalThis.__llmUserData
    if (originalOffline === undefined) delete process.env.PI_OFFLINE
    else process.env.PI_OFFLINE = originalOffline
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(other, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
