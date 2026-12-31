const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')
require('./register-typescript.cjs')
const { getModelReasoningSetting, withModelReasoningSetting } = require('../src/shared/ai-settings.ts')
async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-thinking-'))
  const runtime = await loadPiFixture(`export { getModelCatalog } from './src/main/llm/models/project-model-runtime'; export { updateModelConfig } from './src/main/project/model-config-store'; export { readAISettings, patchAISettings } from './src/main/project/ai-settings-store';`, 'reasoning', {
    '../../desktop/secretStore': 'export const getApiKey = () => ({ key: "", encrypted: true });',
  })
  try {
    const { ModelRuntime } = await import('@earendil-works/pi-coding-agent')
    const { getSupportedThinkingLevels, InMemoryCredentialStore } = await import('@earendil-works/pi-ai')
    const pi = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false })
    let catalog = await runtime.getModelCatalog(root)
    for (const provider of catalog) for (const model of provider.models) assert.deepEqual(model.thinkingLevels, getSupportedThinkingLevels(pi.getModel(provider.id, model.id)))
    await runtime.updateModelConfig(root, 'custom', { api: 'openai-completions', baseUrl: 'https://example.test/v1', models: [
      { id: 'explicit', thinkingLevelMap: { low: 'low', high: 'high' } },
      { id: 'unknown' }, { id: 'previously-implicit', reasoning: true },
      { id: 'off-only', thinkingLevelMap: { off: 'none' } }, { id: 'default-value', thinkingLevelMap: { xhigh: '' } },
    ] })
    catalog = await runtime.getModelCatalog(root)
    const levelsFor = id => catalog.find(provider => provider.id === 'custom').models.find(model => model.id === id).thinkingLevels
    assert.deepEqual(levelsFor('unknown'), [], 'A new custom model must not expose an implicit off level')
    assert.deepEqual(levelsFor('previously-implicit'), [], 'A legacy capability flag must not enable unconfigured levels')
    assert.deepEqual(levelsFor('explicit'), ['low', 'high'], 'Only mapped levels are available')
    assert.deepEqual(levelsFor('off-only'), ['off'], 'Explicit off is a valid standalone choice')
    assert.deepEqual(levelsFor('default-value'), ['xhigh'], 'An enabled level with a blank request value must remain available')
    let settings = { defaultProvider: 'custom', defaultModel: 'explicit', modelThinkingLevels: {}, selectedModels: { custom: ['explicit'], other: [] } }
    settings.modelThinkingLevels = withModelReasoningSetting(settings, 'custom', 'explicit', 'high')
    settings.modelThinkingLevels = withModelReasoningSetting(settings, 'other', 'explicit', 'low')
    await runtime.patchAISettings(root, settings)
    assert.deepEqual(runtime.readAISettings(root).selectedModels, { chatgpt: [] }, 'Providers without saved keys must not persist model selection')
    assert.equal(getModelReasoningSetting(runtime.readAISettings(root), 'custom', 'explicit'), 'high')
    settings.modelThinkingLevels = withModelReasoningSetting(settings, 'custom', 'explicit', 'auto')
    await runtime.patchAISettings(root, settings)
    assert.equal(getModelReasoningSetting(runtime.readAISettings(root), 'custom', 'explicit'), 'auto')
    assert.equal(getModelReasoningSetting(runtime.readAISettings(root), 'other', 'explicit'), 'low')
    console.log('Verified every builtin thinking level against Pi metadata, explicit custom metadata, no guessed capability and native per-model settings.')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
