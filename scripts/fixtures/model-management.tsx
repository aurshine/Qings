import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import AISection from '../../src/renderer/src/features/settings/AISection'
import UsageSection from '../../src/renderer/src/features/settings/UsageSection'
import { emptyUsage } from '../../src/shared/token-usage'
import type { TokenUsageRecord } from '../../src/shared/usage-statistics'
import type { AppSettingsState } from '../../src/renderer/src/global'
import type { ElectronAPI } from '../../src/shared/electron-api'
import { getConfiguredThinkingLevels, type ProviderConfiguration } from '../../src/shared/model-configuration'
import { withModelReasoningSetting, type AISettingsState } from '../../src/shared/ai-settings'
import { ToastProvider, useToast, showError, showToast } from '../../src/renderer/src/utils/toastManager'
import { ToastContainer } from '../../src/renderer/src/components/ToastNotification'
import type { ChatGPTStateView } from '../../src/shared/chatgpt'
import { useProjectAppearance } from '../../src/renderer/src/hooks/useProjectAppearance'
import { useChatModel } from '../../src/renderer/src/features/chat/useChatModel'
import { API_KEY_CHANGED_EVENT } from '../../src/renderer/src/constants'
import { ModelCatalogProvider } from '../../src/renderer/src/modelProviders'
import type { ProviderView } from '../../src/shared/model-catalog'
import { applyAppTheme } from '../../src/renderer/src/themes/appThemes'
import { SettingsNavigation } from '../../src/renderer/src/features/settings/SettingsNavigation'

function Notifications() {
  const { toasts, dismissToast } = useToast()
  return <ToastContainer toasts={toasts} onDismiss={dismissToast} />
}

function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message) }

export function mountModelSettingsPreview(themeId = 'ia-light', background = false) {
  const strataConfig: ProviderConfiguration = { api: 'openai-completions', baseUrl: 'http://127.0.0.1:8080/v1', models: [
    { id: 'Qwen4', contextWindow: 262144, thinkingLevelMap: { off: 'off', low: 'low', high: 'high', xhigh: 'xhigh' } },
    { id: 'Verre', contextWindow: 65536 },
  ] }
  const providers: ProviderView[] = [
    { id: 'openai', name: 'OpenAI', configured: true, isCustom: false, models: [] },
    { id: 'deepseek', name: 'DeepSeek', configured: true, isCustom: false, models: [] },
    { id: 'chatgpt', name: 'ChatGPT 套餐', configured: true, isCustom: false, models: [] },
    { id: 'strata', name: 'Strata', configured: true, isCustom: true, api: strataConfig.api, models: [] },
  ]
  for (const [provider, ids] of [['openai', ['gpt-5.4-mini', 'gpt-5.4']], ['deepseek', ['DeepSeek V4 Flash']], ['chatgpt', ['GPT-5.4']]] as const) {
    providers.find(item => item.id === provider)!.models = ids.map(id => ({
      id, name: id, api: 'openai-completions', baseUrl: 'https://example.test', isCustom: false, contextWindow: 1000, thinkingLevels: [],
    }))
  }
  providers.at(-1)!.models = strataConfig.models!.map(model => ({ ...model, name: model.id, api: strataConfig.api!, baseUrl: strataConfig.baseUrl!,
    isCustom: true, contextWindow: model.contextWindow!, thinkingLevels: getConfiguredThinkingLevels(model.thinkingLevelMap) }))
  const settings: AppSettingsState = {
    themeId, backgroundMemory: true, defaultModel: 'Qwen4', defaultProvider: 'strata',
    selectedModels: Object.fromEntries(providers.map(provider => [provider.id, provider.models.map(model => model.id)])),
    auxiliaryTasks: { memory: { independent: true, models: [{ provider: 'strata', model: 'Qwen4', effort: 'high' }] } },
    auxiliaryModels: [{ provider: 'strata', model: 'Qwen4' }, { provider: 'deepseek', model: 'DeepSeek V4 Flash' }],
  }
  window.electronAPI = { getMemoryStatus: async () => ({ pending: 3, running: false, today: 2, lastLearned: Date.now() }), getModelCatalog: async () => providers, getModelConfig: async () => structuredClone(strataConfig) } as ElectronAPI
  const bodyStyle = document.body.getAttribute('style')
  const previousTheme = document.documentElement.dataset.awThemeId
  document.body.removeAttribute('style')
  applyAppTheme(settings.themeId)
  const tint = 'color-mix(in srgb, var(--aw-bg) 58%, transparent)'
  const backgroundImage = background ? `linear-gradient(${tint}, ${tint}),
    radial-gradient(ellipse at 12% 16%, #9293c3, transparent 65%),
    radial-gradient(ellipse at 69% 80%, #a2a8c5, transparent 65%),
    linear-gradient(120deg, #d7c9e2, #e8d4d8 55%, #c0c2dc)` : undefined
  const root = createRoot(document.getElementById('root')!)
  flushSync(() => root.render(<ModelCatalogProvider root="ai-preview"><div className="app-shell" data-background={background || undefined}
    style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr)', gridTemplateRows: 'minmax(0, 1fr)', height: '100vh', backgroundImage }}>
    <aside className="aw-settings-sidebar p-4"><SettingsNavigation activeSectionId="ai" onSelect={() => {}} /></aside>
    <div className="aw-settings-content h-full overflow-y-auto"><AISection settings={settings} onPatch={() => {}} rootPath="ai-preview" /></div>
  </div></ModelCatalogProvider>))
  return () => {
    root.unmount()
    applyAppTheme(previousTheme ?? 'ia-light')
    if (bodyStyle) document.body.setAttribute('style', bodyStyle)
  }
}

export async function verifyUsageProviders() {
  const providers: ProviderView[] = [
    { id: 'chatgpt', name: 'ChatGPT 套餐', configured: true, isCustom: false, models: [] },
    { id: 'custom', name: '写作网关', configured: true, isCustom: true, models: [] },
  ]
  for (const provider of providers) {
    const ids = provider.isCustom ? ['shared', 'unique'] : ['shared']
    provider.models = ids.map(id => ({ id, name: id, api: 'openai-responses', baseUrl: 'https://example.test',
      contextWindow: 1000, isCustom: provider.isCustom, thinkingLevels: [] }))
  }
  const usage = (provider: string, model: string, input: number): TokenUsageRecord => ({
    id: String(input), occurredAt: Date.now(), provider, model, source: 'chat',
    usage: { usage: { ...emptyUsage(), input, totalTokens: input }, stages: [] },
  })
  window.electronAPI = {
    getModelCatalog: async () => providers,
    getTokenUsage: async () => [
      usage('chatgpt', 'shared', 50), usage('custom', 'shared', 40), usage('', 'shared', 30),
      usage('', 'unique', 20), usage('custom', 'unique', 15), usage('removed', 'retired', 10),
    ],
  } as ElectronAPI
  const root = createRoot(document.getElementById('root')!)
  try {
    flushSync(() => root.render(<ModelCatalogProvider root="usage-fixture">
      <UsageSection settings={{ themeId: 'ia-light' }} onPatch={() => {}} rootPath="usage-fixture" />
    </ModelCatalogProvider>))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const heading = document.querySelector('.usage-heading')
    assert(heading && !/ChatGPT|管理用量/.test(heading.textContent ?? ''), 'Token usage showed ChatGPT plan controls')
    const rows = [...document.querySelectorAll('.usage-model-row')].map(row =>
      [...row.querySelectorAll('.usage-model-title > *, .usage-model-value > strong')].map(cell => cell.textContent).join('|'))
    assert(rows.join(',') === 'shared|ChatGPT 套餐|50,shared|写作网关|40,unique|写作网关|35,shared|未知服务商|30,retired|removed|10',
      `Incorrect usage provider labels or totals: ${rows.join(', ')}`)
    return 'Verified usage provider labels, same-model grouping, and historical attribution.'
  } finally {
    root.unmount()
  }
}

export async function verifyModelCatalogPreload() {
  const remoteA = Promise.withResolvers<ProviderView[]>()
  const remoteB = Promise.withResolvers<ProviderView[]>()
  const requests: string[] = []
  const diagnostics: string[] = []
  const catalog = (project: string): ProviderView[] => [{ id: project, name: project, configured: true, isCustom: true,
    models: [{ id: `model-${project}`, name: `model-${project}`, api: 'openai-completions', baseUrl: 'https://example.test',
      contextWindow: 1000, isCustom: true, thinkingLevels: [] }] }]

  window.electronAPI = {
    reportError: async (_area, detail) => { diagnostics.push(detail) },
    getModelCatalog: async (project, mode) => {
      requests.push(mode)
      if (mode === 'local') return catalog(project)
      return project === 'project-a' ? remoteA.promise : remoteB.promise
    },
  } as ElectronAPI
  const root = createRoot(document.getElementById('root')!)
  const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const render = (project: string, showSettings: boolean) => flushSync(() => root.render(
    <ToastProvider><ModelCatalogProvider root={project}>
      {showSettings && <AISection key={project} settings={{ themeId: 'ia-light', defaultProvider: project }} onPatch={() => {}} rootPath={project} />}
    </ModelCatalogProvider><Notifications /></ToastProvider>,
  ))
  const content = () => document.getElementById('root')!.textContent ?? ''
  render('project-a', false)
  await tick()
  assert(requests.join(',') === 'local,automatic', 'Catalog did not preload before opening settings')
  for (let i = 0; i < 2; i++) {
    render('project-a', true)
    assert(content().includes('project-a') && content().includes('已配置'), 'Opening settings did not immediately show the saved connection')
    flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="配置服务商 project-a"]')!.click())
    assert(document.querySelector('.aw-ai-service-detail')?.textContent?.includes('model-project-a'), 'The preloaded models did not reach the provider details')
    render('project-a', false)
  }
  assert(requests.length === 2, 'Reopening settings fetched the model catalog again')
  render('project-b', true)
  assert(content().includes('正在读取模型配置') && !content().includes('project-a') && !document.querySelector('.aw-ai-service-detail'), 'Project switch exposed stale settings or kept the provider details open')
  await tick()
  assert(content().includes('project-b'), 'Local configuration waited for the remote refresh')
  remoteA.resolve(catalog('project-a'))
  remoteB.reject(new Error('远程目录不可用'))
  await tick()
  assert(content().includes('project-b') && !content().includes('project-a'), 'A stale or failed refresh replaced the current project configuration')
  assert(!document.querySelector('.aw-toast') && diagnostics.length === 1, 'Background failure must be logged silently')
  window.dispatchEvent(new Event('qings:refresh-models'))
  await tick()
  const notification = document.querySelector('.aw-toast[role="alert"] .aw-toast-message')
  assert(notification?.firstElementChild?.textContent === '读取模型目录失败', 'Refresh failure did not identify the failed operation')
  assert(notification.querySelector('.aw-toast-detail')?.textContent === '远程目录不可用' && diagnostics.at(-1)?.includes('远程目录不可用'), 'Refresh reason must be visible and logged')
  root.unmount()
  return 'Verified project catalog preloading, immediate settings reopening, project isolation and offline usability.'
}

export async function verifyPersistedChatModels() {
  let stored: AISettingsState = { defaultProvider: 'deepseek', defaultModel: 'model-a', selectedModels: { deepseek: [] } }
  let configured = true
  let failSave = false
  let manual = 0
  let patch!: (value: Partial<AppSettingsState>) => void
  window.electronAPI = {
    getMemoryStatus: async () => ({ pending: 2, running: false, today: 1 }),
    learnNow: async () => { manual++; return { pending: 2, running: true, today: 1 } },
    getAISettings: async () => structuredClone(stored),
    saveAISettings: async (_root, value) => {
      if (failSave) throw new Error('Fixture write failure')
      stored = structuredClone({ ...stored, ...value })
    },
    reportError: async () => {},
    getProjectUIState: async () => ({}),
    readProjectBackground: async () => null,
    getProjectName: async () => 'Selection fixture',
    getModelCatalog: async () => [{ id: 'deepseek', name: 'DeepSeek', configured, isCustom: false, selectedModels: stored.selectedModels?.deepseek,
      models: ['model-a', 'model-b'].map(id => ({ id, name: id, api: 'openai-completions', baseUrl: 'https://example.test', contextWindow: 1000, isCustom: false, thinkingLevels: ['low', 'high'] })) }],
  } as unknown as ElectronAPI
  function Harness() {
    const appearance = useProjectAppearance('selection-fixture')
    patch = appearance.handleSettingsPatch
    const chat = useChatModel(appearance.appSettings, 'selection-fixture')
    return <div style={{ width: 360 }}>
      <AISection settings={appearance.appSettings} onPatch={patch} rootPath="selection-fixture" />
      <output>{chat.modelOptions.map(option => option.model).join(',')}</output>
    </div>
  }
  const root = createRoot(document.getElementById('root')!)
  const tick = () => new Promise(resolve => setTimeout(resolve, 100))
  const render = (key: string) => flushSync(() => root.render(<ToastProvider><ModelCatalogProvider root="selection-fixture">
    <Harness key={key} />
  </ModelCatalogProvider><Notifications /></ToastProvider>))
  const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
  const picker = () => button('添加辅助模型')
  const rows = () => [...document.querySelectorAll('.aw-auxiliary-model-list li')].map(row => row.querySelector('span')?.textContent)
  const openOptions = () => {
    flushSync(() => picker().click())
    return [...document.getElementById(picker().getAttribute('aria-controls')!)!.querySelectorAll<HTMLButtonElement>('[role="option"]')]
  }
  const add = (model: string) => {
    const option = openOptions().find(item => item.textContent?.startsWith(model))
    assert(option, `Auxiliary picker missing ${model}`)
    flushSync(() => option.click())
  }
  render('initial')
  await tick()
  const click = (label: string) => flushSync(() => [...document.querySelectorAll('button')].find(b => b.textContent === label)!.click())
  const memory = () => document.querySelector<HTMLButtonElement>('button[role="switch"]')!
  click('自主记忆')
  assert(memory().getAttribute('aria-checked') === 'false', 'Background creation memory must be opt-in')
  flushSync(() => memory().click())
  await tick()
  assert(stored.backgroundMemory === true, 'Background memory switch was not saved')
  flushSync(() => button('学习频率').click())
  click('自定义')
  await tick()
  const minutes = document.querySelector<HTMLInputElement>('input[aria-label="空闲等待时间"]')!
  minutes.value = '7'
  flushSync(() => minutes.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await tick()
  assert(stored.memorySchedule?.custom.minutes === 7 && stored.memorySchedule.frequency === 'custom', 'Custom schedule was not saved ' + JSON.stringify(stored.memorySchedule))
  const row = document.querySelector<HTMLElement>('.aw-memory-settings .aw-settings-switch')!
  const bounds = row.getBoundingClientRect()
  const panel = document.querySelector<HTMLElement>('.aw-memory-settings')!.getBoundingClientRect()
  assert(panel.width - bounds.width <= 3 && bounds.height >= 48 && parseFloat(getComputedStyle(row).paddingLeft) >= 12
    && getComputedStyle(row).borderRadius === '0px', 'Memory switch highlight must cover the full row with inset contents')
  click('立即学习')
  await tick()
  assert(manual === 1, 'Manual learning did not start')
  click('辅助模型')
  assert(document.querySelector('output')?.textContent === '' && picker().disabled, 'Unselected models appeared in chat or auxiliary settings')
  flushSync(() => patch({ selectedModels: { deepseek: ['model-a'] } }))
  await tick()
  assert(document.querySelector('output')?.textContent === 'model-a', 'Saving selection did not immediately refresh chat')
  const options = openOptions()
  assert(options.length === 1 && options[0].textContent?.startsWith('model-a'), 'Auxiliary models must match the chat selection')
  flushSync(() => options[0].click())
  await tick()
  assert(rows().join(',') === 'model-a' && picker().disabled, 'Added model was missing or could be added twice')
  flushSync(() => patch({ selectedModels: { deepseek: ['model-a', 'model-b'] } }))
  await tick()
  add('model-b')
  await tick()
  assert(rows().join(',') === 'model-a,model-b', 'Adding did not append to the list')
  assert(button('上移 DeepSeek model-a').disabled && button('下移 DeepSeek model-b').disabled, 'Moves outside the list were enabled')
  flushSync(() => button('上移 DeepSeek model-b').click())
  await tick()
  assert(stored.auxiliaryModels?.map(item => item.model).join(',') === 'model-b,model-a', 'Reordered models were not saved')
  render('reloaded')
  await tick()
  click('自主记忆')
  assert(memory().getAttribute('aria-checked') === 'true', 'Changing models reset the saved memory switch')
  flushSync(() => document.querySelector<HTMLButtonElement>('.aw-memory-settings .aw-task-heading')!.click())
  assert(document.querySelector('.aw-task-heading[aria-expanded=true]')?.textContent?.includes('自主记忆'), 'Wrong task expanded')
  click('独立配置')
  await tick()
  assert(stored.auxiliaryTasks?.memory?.models.length === 2, 'Initial task order was not copied')
  flushSync(() => document.querySelector<HTMLButtonElement>('.aw-task-body [aria-label="思考强度"]')!.click())
  click('高')
  await tick()
  assert(stored.auxiliaryTasks?.memory?.models[0].effort === 'high' && !stored.auxiliaryModels?.[0].effort, 'Effort leaked into common list')
  click('使用通用配置')
  await tick()
  assert(!stored.auxiliaryTasks?.memory?.independent && stored.auxiliaryTasks?.memory?.models[0].effort === 'high', 'Task settings lost')

  assert(rows().join(',') === 'model-b,model-a', 'Reload did not restore the saved order')
  const list = document.querySelector<HTMLElement>('.aw-auxiliary-model-list')!
  assert(list.scrollWidth <= list.clientWidth, 'Auxiliary model controls overflowed at 360 px')
  failSave = true
  flushSync(() => button('移除 DeepSeek model-a').click())
  await tick()
  const saveError = document.querySelector('[role="alert"] .aw-toast-message')
  assert(rows().join(',') === 'model-b,model-a' && saveError?.firstElementChild?.textContent === '保存 AI 配置失败'
    && saveError.querySelector('.aw-toast-detail')?.textContent === 'Fixture write failure', 'Failed save did not restore the saved list and report the error')
  click('自主记忆')
  flushSync(() => memory().click())
  await tick()
  assert(memory().getAttribute('aria-checked') === 'true', 'Failed save did not restore the memory switch')
  click('辅助模型')
  failSave = false
  stored.selectedModels = { deepseek: ['model-b'] }
  window.dispatchEvent(new Event('focus'))
  await tick()
  assert(document.querySelector('output')?.textContent === 'model-b', 'Focus did not load externally edited selection')
  assert(document.querySelector('.aw-auxiliary-model-list')?.textContent?.includes('model-aDeepSeek · 不可选'), 'A previously saved but unchecked model was missing or still marked available')
  flushSync(() => button('移除 DeepSeek model-a').click())
  await tick()
  assert(stored.auxiliaryModels?.map(item => item.model).join(',') === 'model-b', 'Unavailable auxiliary model could not be removed')
  configured = false
  stored.selectedModels = { deepseek: [] }
  window.dispatchEvent(new Event(API_KEY_CHANGED_EVENT))
  await tick()
  assert(document.querySelector('output')?.textContent === '', 'Deleting a key did not remove chat models')
  root.unmount()
  return 'Verified shared chat and auxiliary options, persisted ordering, duplicate prevention, reload, failed write recovery, selection refresh and key deletion.'
}

export async function verifyModelManagement() {
  const configs: Record<string, ProviderConfiguration> = { custom: { baseUrl: 'https://example.test/v1', api: 'openai-completions', models: [
    { id: 'writer', reasoning: true, input: ['text', 'image'], contextWindow: 32000, thinkingLevelMap: { off: null, low: 'low', high: 'high' } },
    { id: 'Qwen4' }, { id: 'Verre' },
  ] } }
  let writes = 0
  const loggedErrors: string[] = []
  const deletedKeys: string[] = []
  const savedKeys: Record<string, string> = { custom: 'existing-custom-key', google: 'existing-google-key' }
  let failKeySave = true
  let submittedKey = ''
  let allowDelete = true
  let failDelete = false
  let failModelSave = false
  window.confirm = () => allowDelete
  let settings: AppSettingsState = { themeId: 'ia-light', defaultProvider: 'custom', defaultModel: 'writer' }
  let patch: (value: Partial<AppSettingsState>) => void
  let chatGPT: ChatGPTStateView = { accounts: [] }
  let planNoticeShown = false, usageOpened = 0, holdLogin = false
  const selectedAccounts: string[] = []
  let cancelLogin: (() => void) | undefined
  window.electronAPI = {
    getModelCatalog: async () => [
      { id: 'openai', name: 'OpenAI', configured: Boolean(savedKeys.openai), isCustom: false, models: [{ id: 'builtin', name: 'Builtin', api: 'openai-responses', baseUrl: 'https://example.test', isCustom: false, thinkingLevels: ['off', 'low'] }] },
      { id: 'deepseek', name: 'DeepSeek', configured: false, isCustom: false, models: [] },
      { id: 'google', name: 'Google', configured: true, isCustom: false, models: Array.from({ length: 40 }, (_, index) => ({ id: `gemini-model-${index}-${'long-model-id-'.repeat(8)}`, name: `Gemini ${index} ${'Long preview model name '.repeat(6)}`, api: 'google-generative-ai', baseUrl: `https://generativelanguage.googleapis.com/v1beta/${'long-path/'.repeat(8)}`, isCustom: false, thinkingLevels: ['low', 'high'] })) },
      ...Object.entries(configs).map(([id, config]) => ({ id, name: id, api: config.api, configured: Boolean(savedKeys[id]), isCustom: true, models: (config.models ?? []).map(model => ({ id: model.id, name: model.name ?? model.id, api: model.api ?? config.api!, baseUrl: model.baseUrl ?? config.baseUrl!, isCustom: true, contextWindow: model.contextWindow ?? 128000, thinkingLevels: getConfiguredThinkingLevels(model.thinkingLevelMap) })) })),
      { id: 'chatgpt', name: 'ChatGPT 套餐', configured: chatGPT.accounts.some(account => account.id === chatGPT.activeAccountId && account.sharing), isCustom: false, models: chatGPT.accounts.some(account => account.id === chatGPT.activeAccountId && account.sharing) ? [{ id: 'plan-model', name: '套餐模型', api: 'openai-responses', baseUrl: 'https://api.openai.com/v1', contextWindow: 128000, isCustom: false, thinkingLevels: ['off', 'low'] }] : [] },
    ],
    getModelConfig: async (_root, provider) => structuredClone(configs[provider] ?? null),
    updateModelConfig: async (_root, provider, config) => {
      if (!config && failDelete) throw new Error('Delete failed')
      if (config && failModelSave) throw new Error('Model save failed')
      writes++
      if (config) configs[provider] = structuredClone(config)
      else delete configs[provider]
    },
    setApiKey: async (_root, provider, key) => {
      submittedKey = key
      if (failKeySave) return { ok: false, encrypted: false, error: '环境变量未设置' }
      savedKeys[provider] = 'resolved-test-key'
      return { ok: true, encrypted: false }
    },
    getChatGPTState: async () => structuredClone(chatGPT),
    signInChatGPT: async () => {
      if (holdLogin) return new Promise((_resolve, reject) => { cancelLogin = () => reject(new Error('ChatGPT 登录已取消或超时')) })
      chatGPT = { activeAccountId: 'account-1', accounts: [
        { id: 'account-1', label: '连接 1', email: 'author@example.test', connected: true, sharing: true },
        { id: 'account-2', label: '连接 2', email: `author+${'long-address-'.repeat(9)}@example.test`, connected: false, sharing: false },
      ], firstPlanUse: !planNoticeShown }
      planNoticeShown = true
      return structuredClone(chatGPT)
    },
    cancelChatGPTSignIn: async () => { cancelLogin?.() },
    selectChatGPTAccount: async (_root, id) => { selectedAccounts.push(id); chatGPT = { ...chatGPT, activeAccountId: id }; return structuredClone(chatGPT) },
    signOutChatGPT: async () => { chatGPT = { activeAccountId: 'account-1', accounts: [{ ...chatGPT.accounts[0], connected: false, sharing: false }] }; return { state: structuredClone(chatGPT), revoked: true } },
    openChatGPTUsage: async () => { usageOpened++ },
    getApiKey: async (_root, provider) => ({ key: savedKeys[provider] ?? '', encrypted: false }),
    deleteApiKey: async (_root, provider) => { deletedKeys.push(provider); delete savedKeys[provider]; return true },
    reportError: async (_area, detail) => { loggedErrors.push(detail) },
  } as ElectronAPI
  function Harness() {
    const [state, setState] = React.useState(settings)
    patch = value => setState(current => { settings = { ...current, ...value }; return settings })
    return <ToastProvider><div className="aw-settings-content h-full overflow-y-auto"><AISection settings={state} onPatch={patch} rootPath="project-a" /></div><Notifications /></ToastProvider>
  }
  const root = createRoot(document.getElementById('root')!)
  const tick = () => new Promise(resolve => setTimeout(resolve, 50))
  const input = (selector: string, value: string) => {
    const element = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
    assert(element, `Missing input ${selector}`)
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    flushSync(() => { Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })) })
  }
  const details = () => document.querySelector<HTMLElement>('.aw-ai-service-detail')!
  const click = (label: string) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getClientRects().length && (button.textContent === label || button.getAttribute('aria-label') === label || (button.getAttribute('role') === 'option' && button.textContent?.startsWith(label))))
    assert(button && !button.disabled, `Missing enabled button ${label}`)
    flushSync(() => { button.focus(); button.click() })
  }
  const openProvider = (name: string) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('.aw-ai-service-row button')].find(item => item.getAttribute('aria-label') === `配置服务商 ${name}`)
    assert(button, `Missing service ${name}`)
    flushSync(() => { button.focus(); button.click() })
  }
  const addProvider = (name: string) => { click('添加服务商'); click(name) }
  const openKey = () => click('连接')
  const escape = (element: Element) => flushSync(() => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  const closeDetails = () => escape(details().querySelector('h3')!)
  const modelInput = (label: string) => details().querySelector<HTMLInputElement>(`.aw-ai-editor input[aria-label="${label}"]`)!
  const openThinking = () => {
    const section = details().querySelector<HTMLDetailsElement>('.aw-ai-thinking')!
    if (!section.open) flushSync(() => section.querySelector('summary')!.click())
    return section
  }
  const enabledLevels = () => [...details().querySelectorAll<HTMLInputElement>('.aw-ai-thinking [role="switch"]:checked')]
    .map(input => input.getAttribute('aria-label')).join(',')
  const toggleLevel = (label: string) => flushSync(() => modelInput(`${label} 可用`).click())
  const editModel = async (id: string) => { click(`配置 ${id}`); await tick() }
  const savedModel = (id: string) => configs.custom.models!.find(model => model.id === id)!
  flushSync(() => root.render(<ModelCatalogProvider root="project-a"><Harness /></ModelCatalogProvider>))
  await tick()
  assert([...document.querySelectorAll('.aw-ai-tabs button')].map(item => item.textContent).join(',') === '模型服务,辅助模型,自主记忆', 'AI settings did not expose the three project sections')
  assert(details().textContent?.includes('writer') && !document.querySelector('[aria-label="配置服务商 OpenAI"]'), 'The wide service page did not open the default provider or exposed an unconfigured built-in service')
  click('辅助模型')
  assert(!details() && document.querySelector('[aria-label="添加辅助模型"]'), 'Auxiliary models did not get a dedicated workspace')
  click('模型服务')
  openProvider('custom'); await tick()
  assert(details().textContent?.includes('writer'), 'Catalogue did not reach the provider details')
  assert(!details().querySelector('.aw-ai-editor, .aw-key-input') && !document.getElementById('root')!.inert && !document.querySelector('.aw-dialog-backdrop'), 'Provider details must remain in the settings page with fields closed')
  assert(details().querySelector('h3') === document.activeElement, 'Opening a provider did not focus the detail heading')
  openProvider('Google'); await tick()
  assert(details().querySelector('h3')?.textContent === 'Google' && document.querySelector('.aw-ai-service-button[aria-current="true"]')?.textContent?.includes('Google'), 'Switching providers did not update the adjacent details or selected row')
  openProvider('custom')
  openKey()
  assert(!details().textContent?.includes('.llm.yaml'), 'API key settings displayed a storage location reminder')
  const keyInput = () => document.querySelector<HTMLInputElement>('.aw-key-input input')!
  assert(keyInput().value === '', 'Default reference replaced a saved key mask')
  click('读取'); await tick()
  assert(keyInput().value === 'existing-custom-key', 'Saved key could not be read')
  click('模型')
  assert(!keyInput(), 'Leaving the connection tab kept the revealed key mounted')
  openKey()
  assert(keyInput().type === 'password' && keyInput().value === '', 'Reopening credentials did not restore the mask')
  click('读取'); await tick()
  click('隐藏'); await tick()
  assert(keyInput().value === '', 'Hiding a saved key must restore the mask')
  escape(document.activeElement!)
  assert(document.activeElement?.getAttribute('aria-label') === '配置服务商 custom', 'Escape did not restore the provider selection focus')
  addProvider('OpenAI'); openKey()
  await tick()
  assert(keyInput().value === '$OPENAI_API_KEY', 'Missing key did not receive the uppercase provider reference')
  click('显示'); await tick()
  assert(keyInput().type === 'text' && keyInput().value === '$OPENAI_API_KEY', 'Default reference could not be shown')
  click('保存'); await tick()
  assert(submittedKey === '$OPENAI_API_KEY' && keyInput().value === '$OPENAI_API_KEY', 'Failed save lost the reference or submitted the wrong key')
  input('.aw-key-input input', 'manual-key')
  await tick()
  assert(keyInput().value === 'manual-key', 'Manual key was overwritten by the default')
  input('.aw-key-input input', '$OPENAI_API_KEY')
  failKeySave = false
  click('保存'); await tick()
  assert(keyInput().value === '' && keyInput().type === 'password', 'Successful save did not restore the saved-key mask')
  click('清除'); await tick()
  assert(keyInput().value === '$OPENAI_API_KEY' && !savedKeys.openai, 'Clearing a key did not restore the editable default')
  assert(deletedKeys.shift() === 'openai', 'Clear removed another provider key')
  click('模型')
  assert(document.querySelector<HTMLButtonElement>('[role="checkbox"]')?.disabled, 'Models without saved keys must not be selectable')
  assert(!document.body.textContent?.includes('Temperature') && !document.body.textContent?.includes('生成参数'), 'Temperature controls survived')
  assert(!document.querySelector('input[type="range"]'), 'Sampling slider survived')
  assert(!document.body.textContent?.includes('首轮必须调用'), 'Forced tool-choice control survived')
  closeDetails(); addProvider('DeepSeek'); openKey(); await tick()
  assert(keyInput().value === '$DEEPSEEK_API_KEY', 'Switching providers did not replace the previous default reference')
  closeDetails(); openProvider('Google'); openKey(); await tick()
  assert(keyInput().value === '', 'Switching to a saved provider retained the previous default reference')
  click('模型')
  input('input[aria-label="搜索模型"]', 'gemini-model-39-')
  assert(details().querySelectorAll('.aw-ai-model-card').length === 1 && details().textContent?.includes('Gemini 39'), 'Model search did not match IDs')
  input('input[aria-label="搜索模型"]', '')
  const list = document.querySelector<HTMLElement>('[aria-label="模型列表"]')!
  const initialHeight = list.getBoundingClientRect().height
  for (const width of ['', '360px']) {
    details().style.width = width
    await tick()
    assert(list.scrollHeight > list.clientHeight && list.clientHeight <= 420, 'Large model catalogue is not independently scrollable')
    assert(list.scrollWidth <= list.clientWidth + 1, 'Long model metadata overflowed list width')
    assert(document.documentElement.scrollWidth <= window.innerWidth, 'Model cards overflowed the settings page')
    const card = list.querySelector<HTMLElement>('.aw-ai-model-card')!
    assert(card.getBoundingClientRect().right <= list.getBoundingClientRect().right, 'Model card escaped its container')
    const modelName = card.querySelector<HTMLElement>('.truncate')!
    assert(modelName.scrollWidth > modelName.clientWidth, 'Long model names are not truncated')
    assert(!card.textContent?.includes('google-generative-ai'), 'Technical API metadata is visible in the model list')
    assert(!card.querySelector('[title]'), 'Model cards should not show native hover titles')
    list.scrollTop = list.scrollHeight
    assert(list.scrollTop > 0, 'Model list cannot scroll to its last item')
  }
  details().style.width = ''
  const lastModel = list.querySelector<HTMLButtonElement>('.aw-ai-model-card:last-child button')!
  flushSync(() => lastModel.click())
  await tick()
  assert(lastModel.getAttribute('aria-checked') === 'true', 'Last model could not be selected')
  const firstModel = list.querySelector<HTMLButtonElement>('[role="checkbox"]')!
  firstModel.focus()
  assert(getComputedStyle(firstModel).backgroundColor === 'rgba(0, 0, 0, 0)', 'Model focus introduced an inset card background')
  flushSync(() => firstModel.click())
  await tick()
  assert(firstModel.getAttribute('aria-checked') === 'true' && lastModel.getAttribute('aria-checked') === 'true', 'Selecting another model cleared the previous selection')
  flushSync(() => firstModel.click())
  await tick()
  assert(firstModel.getAttribute('aria-checked') === 'false' && lastModel.getAttribute('aria-checked') === 'true', 'Deselecting a model changed another selection')
  assert(Math.abs(list.getBoundingClientRect().height - initialHeight) < 1, 'Selection changed model list height')
  assert(!document.querySelector('[aria-label="思考强度"]'), 'Reasoning configuration is not separate from the scroll region')
  assert(!document.body.textContent?.includes('Pi'), 'Internal Pi hints remain visible')
  openProvider('custom'); await tick()
  await editModel('Qwen4')
  assert(!details().querySelector('[aria-label="模型列表"]')?.getClientRects().length && document.activeElement === modelInput('模型 ID'), 'Editor must take over the model area and focus the form')
  assert(modelInput('上下文窗口').value === '' && modelInput('最大输出').value === '', 'Inherited limits appeared as explicit settings')
  click('模型 API 类型')
  const apiPicker = () => details().querySelector<HTMLButtonElement>('[role="combobox"][aria-label="模型 API 类型"]')!
  assert(apiPicker().textContent?.includes('继承服务商') && apiPicker().getAttribute('aria-expanded') === 'true', 'The API picker did not open on its inherited option')
  escape(apiPicker())
  assert(!!modelInput('模型 ID') && apiPicker().getAttribute('aria-expanded') === 'false' && document.activeElement === apiPicker(), 'Escape from the API picker closed the editor or lost focus')
  input('input[aria-label="上下文窗口"]', '0')
  click('保存模型'); await tick()
  assert(!Object.hasOwn(savedModel('Qwen4'), 'contextWindow') && !!modelInput('模型 ID'), 'Zero window was saved or closed the form')
  input('input[aria-label="上下文窗口"]', '262144')
  failModelSave = true
  click('保存模型'); await tick()
  assert(modelInput('上下文窗口').value === '262144' && !Object.hasOwn(savedModel('Qwen4'), 'contextWindow'), 'Failed save lost the window draft or incorrectly changed storage')
  openKey(); click('模型')
  assert(modelInput('上下文窗口').value === '262144', 'Visiting the connection settings lost the model draft')
  failModelSave = false
  click('保存模型'); await tick()
  assert(savedModel('Qwen4').contextWindow === 262144 && !Object.hasOwn(savedModel('Qwen4'), 'maxTokens'), 'Saving one capacity field materialized a default in the other')
  await editModel('Verre')
  click('模型 API 类型'); click('openai-responses')
  input('input[aria-label="上下文窗口"]', '65536')
  input('input[aria-label="最大输出"]', '8192')
  click('保存模型'); await tick()
  await editModel('Verre')
  assert(modelInput('上下文窗口').value === '65536' && modelInput('最大输出').value === '8192', 'Verre limits were not restored from configuration')
  assert(apiPicker().textContent?.includes('openai-responses') && savedModel('Verre').api === 'openai-responses', 'The explicit API choice was not stored and restored')
  escape(modelInput('模型 ID'))
  assert(document.activeElement?.getAttribute('aria-label') === '配置 Verre' && !modelInput('模型 ID'), 'Closing the model editor did not restore focus to the model list')
  await editModel('Qwen4')
  assert(modelInput('上下文窗口').value === '262144' && modelInput('最大输出').value === '', 'The first model adopted the second model’s capacity')
  input('input[aria-label="上下文窗口"]', '')
  const thinking = openThinking()
  assert(!thinking.querySelector('[aria-label="思考能力"]'), 'The redundant capability selector is still present')
  assert(thinking.querySelectorAll('[role="switch"]').length === 7 && enabledLevels() === '' && modelInput('低 请求值').disabled,
    'Every unconfigured thinking level must start off with its value disabled')
  for (const label of ['关闭', '低', '高', '超高']) toggleLevel(label)
  assert(modelInput('低 请求值').placeholder === 'low' && !modelInput('低 请求值').disabled, 'Enabling a level did not reveal its request value')
  for (const [level, value] of [['关闭', 'off'], ['高', 'high'], ['超高', ' xhigh ']]) input(`input[aria-label="${level} 请求值"]`, value)
  click('保存模型'); await tick()
  assert(!Object.hasOwn(savedModel('Qwen4'), 'contextWindow') && savedModel('Verre').contextWindow === 65536, 'Clearing one model removed another model’s limits')
  assert(!Object.hasOwn(savedModel('Qwen4'), 'reasoning') && JSON.stringify(savedModel('Qwen4').thinkingLevelMap) === '{"off":"off","low":"","high":"high","xhigh":"xhigh"}',
    'Saving must store only the explicitly enabled levels, including a blank request value')
  await editModel('Qwen4')
  assert(modelInput('上下文窗口').value === '' && modelInput('超高 请求值').value === 'xhigh' && modelInput('中 请求值').disabled,
    'Configuration did not restore cleared limits and explicit thinking values')
  assert(enabledLevels() === '关闭 可用,低 可用,高 可用,超高 可用' && modelInput('低 请求值').value === '', 'Reopening changed which levels were enabled')
  input('input[aria-label="高 请求值"]', '')
  toggleLevel('超高')
  assert(modelInput('超高 请求值').disabled, 'Turning off a level left its request value editable')
  click('保存模型'); await tick()
  assert(savedModel('Qwen4').thinkingLevelMap?.high === '' && !Object.hasOwn(savedModel('Qwen4').thinkingLevelMap!, 'xhigh'),
    'Clearing a request value and turning off a level were not saved independently')
  await editModel('Qwen4')
  for (const label of ['关闭', '低', '高']) toggleLevel(label)
  click('保存模型'); await tick()
  assert(!Object.hasOwn(savedModel('Qwen4'), 'thinkingLevelMap'), 'Disabling the final level kept the old mapping')
  await editModel('Qwen4')
  openThinking()
  assert(enabledLevels() === '', 'Reopening a model with every level disabled exposed thinking options')
  click('取消')

  await editModel('writer')
  assert(enabledLevels() === '低 可用,高 可用', 'An existing explicit mapping did not reopen with the chosen levels only')
  assert(!document.body.textContent?.includes('高级模型能力配置') && !document.querySelector('textarea'), 'Advanced model JSON editor remains in settings')
  assert(document.querySelector<HTMLInputElement>('input[aria-label="请求地址"]')!.value === '', 'Editing materialized the inherited provider URL')
  input('input[aria-label="模型 ID"]', 'writer-edited')
  click('保存模型'); await tick()
  assert(savedModel('writer-edited').contextWindow === 32000 && JSON.stringify(savedModel('writer-edited').input) === '["text","image"]', 'GUI save did not retain metadata')
  assert(!Object.hasOwn(savedModel('writer-edited'), 'api'), 'Editing materialized the inherited API')
  assert(!Object.hasOwn(configs.custom.models!.find(model => model.id === 'writer-edited')!, 'baseUrl'), 'Blank model URL must be omitted before IPC')
  assert(settings.defaultModel === 'writer-edited' && settings.defaultProvider === 'custom', 'Selection is not provider/id')
  click('配置 writer-edited'); await tick()
  input('input[aria-label="请求地址"]', ' https://override.example.test/v1 ')
  click('保存模型'); await tick()
  assert(configs.custom.models!.find(model => model.id === 'writer-edited')!.baseUrl === 'https://override.example.test/v1', 'Explicit model URL was not saved')
  click('配置 writer-edited'); await tick()
  input('input[aria-label="请求地址"]', '   ')
  click('保存模型'); await tick()
  assert(!Object.hasOwn(configs.custom.models!.find(model => model.id === 'writer-edited')!, 'baseUrl'), 'Clearing model URL retained the previous or advanced metadata override')
  click('添加模型')
  input('input[aria-label="模型 ID"]', 'inherited-model')
  click('保存模型'); await tick()
  assert(configs.custom.models!.find(model => model.id === 'inherited-model')!.contextWindow === undefined, 'New model inherited capabilities from a previous edit')
  assert(!Object.hasOwn(configs.custom.models!.find(model => model.id === 'inherited-model')!, 'baseUrl'), 'Adding with a blank URL sent an undefined field')
  flushSync(() => patch({ defaultModel: 'writer-edited' }))
  flushSync(() => patch({ modelThinkingLevels: withModelReasoningSetting(settings, 'custom', 'writer-edited', 'high') }))
  await tick()
  assert(!document.querySelector('[aria-label="思考强度"]'), 'Thinking setting remains in settings')
  click('移除 writer-edited'); await tick()
  assert(!configs.custom.models!.some(model => model.id === 'writer-edited'), 'Remove retained custom model')
  closeDetails(); click('添加服务商'); await tick()
  const providerMenu = document.querySelector('[role="listbox"][aria-label="添加服务商"]')!
  const groups = [...providerMenu.querySelectorAll('.aw-select-group')]
  assert(groups.map(group => group.textContent).join(',') === '订阅服务,内置服务,自定义', 'Subscription services must appear first in the provider directory')
  assert(groups[0].nextElementSibling?.querySelector('[role="option"]')?.textContent?.includes('ChatGPT 套餐'), 'ChatGPT must appear in the subscription group')
  assert(!providerMenu.textContent?.includes('Google'), 'Configured providers should be managed from the overview')
  click('创建自定义服务商'); await tick()
  input('input[aria-label="服务商 ID"]', 'new-provider')
  input('input[placeholder="https://example.com/v1"]', 'https://new.example.test/v1')
  click('创建'); await tick()
  assert(configs['new-provider']?.baseUrl === 'https://new.example.test/v1', 'Create did not use native provider config')
  assert(details().querySelector('h3')?.textContent === 'new-provider', 'Async catalogue refresh lost provider selection')
  openKey()
  assert(keyInput().value === '$NEW_PROVIDER_API_KEY', 'Custom provider reference did not normalize punctuation')
  const beforeDeletion = writes
  closeDetails()
  assert(document.querySelector('[aria-label="配置服务商 new-provider"]')?.closest('li')?.textContent?.includes('未配置密钥'), 'Unconfigured custom providers are hidden from the overview')
  openProvider('custom'); openKey()
  allowDelete = false
  click('删除服务商'); await tick()
  assert(configs.custom && settings.defaultProvider === 'new-provider' && writes === beforeDeletion, 'Cancelled deletion changed configuration or selection')
  allowDelete = true
  failDelete = true
  click('删除服务商'); await tick()
  assert(configs.custom && settings.defaultProvider === 'new-provider' && deletedKeys.length === 0, 'Failed deletion changed selection or deleted credentials')
  failDelete = false
  click('删除服务商'); await tick()
  assert(!configs.custom && settings.defaultProvider === 'new-provider' && settings.defaultModel === '', 'Deleting another provider changed the current selection')
  assert(!details().textContent?.includes('existing-custom-key') && details().querySelector('h3')?.textContent !== 'custom', 'Deleting the open provider did not dismiss its settings')
  openProvider('new-provider'); click('模型'); click('添加模型')
  input('input[aria-label="模型 ID"]', 'stale-draft')
  openKey()
  click('删除服务商'); await tick()
  assert(!configs['new-provider'] && String(settings.defaultProvider) === 'openai' && String(settings.defaultModel) === 'builtin', 'Deleting the active provider did not select the fallback provider and model')
  assert(details().querySelector('h3')?.textContent !== 'new-provider', 'Deleted provider remained open')
  assert(!document.querySelector('[aria-label="配置服务商 new-provider"]'), 'Deleted provider remained in the overview')
  addProvider('OpenAI'); click('模型'); click('添加模型')
  assert(modelInput('模型 ID').value === '', 'Deleted provider model draft leaked to the next provider')
  click('取消'); openKey()
  assert(deletedKeys.join(',') === 'custom,new-provider', 'Deletion did not clean up the targeted provider credentials')
  assert(!details().textContent?.includes('删除服务商'), 'Deleting a built-in provider was offered')
  assert(!document.body.textContent?.includes('测试当前模型'), 'Connection test remains visible')
  closeDetails(); addProvider('ChatGPT 套餐'); await tick()
  assert(document.body.textContent?.includes('Continue with ChatGPT'), 'ChatGPT sign-in is missing')
  assert(!document.querySelector('.aw-key-input') && !document.querySelector('input[aria-label="模型 ID"]'), 'ChatGPT must not offer key or endpoint overrides')
  click('Continue with ChatGPT'); await tick(); await tick()
  assert(document.body.textContent?.includes('已连接 · 已启用 ChatGPT 套餐用量'), 'Sign-in did not display granted plan usage')
  assert(document.querySelector('[aria-label="已启用 ChatGPT 套餐"]'), 'First sign-in must confirm plan usage')
  click('知道了'); await tick()
  const accountPicker = () => document.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="ChatGPT 账号"]')!
  click('ChatGPT 账号'); await tick()
  const accountList = document.getElementById(accountPicker().getAttribute('aria-controls')!)!
  assert(accountList?.querySelectorAll('[role="option"]').length === 2, 'Saved accounts did not appear in the themed picker')
  assert(accountList.textContent?.includes('已授权套餐用量') && accountList.textContent.includes('已退出 · 可重新登录'), 'Account states must be visible in the picker')
  const longAccount = accountList.querySelectorAll<HTMLButtonElement>('[role="option"]')[1]
  const accountLabel = longAccount.querySelector<HTMLElement>('.truncate')!
  assert(accountLabel.scrollWidth > accountLabel.clientWidth, 'Long account labels must truncate within the menu')
  assert(accountList.scrollWidth <= accountList.clientWidth, 'Long account email overflowed the account list')
  flushSync(() => longAccount.click()); await tick()
  assert(selectedAccounts.at(-1) === 'account-2' && accountPicker().textContent?.includes('连接 2'), 'Mouse selection lost the account registration ID')
  assert(accountPicker().getAttribute('aria-expanded') === 'false', 'Selection left the menu open')
  const accountKey = (key: string) => flushSync(() => accountPicker().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
  accountPicker().focus(); accountKey('ArrowDown'); await tick(); accountKey('Home'); await tick(); accountKey('Enter'); await tick()
  assert(selectedAccounts.at(-1) === 'account-1', 'Keyboard selection did not restore the selected account')
  accountKey('Enter'); await tick(); accountKey('Escape'); await tick()
  assert(accountPicker().getAttribute('aria-expanded') === 'false' && document.activeElement === accountPicker(), 'Escape must close the account picker and return focus')
  click('模型'); click('套餐模型'); await tick()
  assert(settings.selectedModels?.chatgpt?.includes('plan-model'), 'Account model was not selectable for chat')
  assert(![...details().querySelectorAll('button')].some(button => button.textContent === '添加模型'), 'ChatGPT model workspace exposed custom endpoint controls')
  click('账号'); await tick()
  click('管理 ChatGPT 用量'); await tick()
  assert(usageOpened === 1, 'Usage action did not reach the trusted bridge')
  click('退出登录'); await tick()
  assert(document.body.textContent?.includes('已退出 · 可重新登录此连接'), 'Logout did not preserve a reconnectable registration')
  click('Continue with ChatGPT'); await tick()
  assert(!document.querySelector('[aria-label="已启用 ChatGPT 套餐"]'), 'Plan notice repeated after reauthorization')
  holdLogin = true
  click('Continue with ChatGPT'); await tick()
  assert(document.body.textContent?.includes('等待浏览器授权'), 'Pending sign-in is not visible')
  assert(accountPicker().disabled, 'Pending sign-in must prevent switching accounts')
  click('模型'); click('账号')
  assert(accountPicker().disabled, 'Visiting the model list reset a pending authorization')
  click('取消登录'); await tick()
  assert(document.body.textContent?.includes('登录已取消'), 'Cancelled sign-in did not recover')
  holdLogin = false
  click('Continue with ChatGPT'); await tick()
  document.querySelector('[aria-label="ChatGPT 账号设置"]')!.scrollIntoView({ block: 'center' })
  const clearNotifications = async () => {
    document.querySelectorAll<HTMLButtonElement>('[aria-label="关闭通知"]').forEach(button => button.click())
    await new Promise(resolve => setTimeout(resolve, 350))
  }
  const providerMessage = '403: {"type":"FreeTierError","message":"OpenCode\'s free tier can only be used from within OpenCode"}'
  for (const type of ['auth', 'rate_limit', 'network', 'timeout', 'server', 'unknown'] as const) {
    await clearNotifications()
    const message = type === 'auth' ? providerMessage : `diagnostic-${type}: ${'long-detail-'.repeat(60)}`
    showError('连接失败，请检查网络和模型设置后重试', message); await tick()
    const notification = document.querySelector('[role="alert"]') as HTMLElement
    const text = notification.querySelector('.aw-toast-message')!
    assert(text.firstElementChild?.textContent === '连接失败，请检查网络和模型设置后重试', 'Toast did not show the operation title')
    const detail = text.querySelector('.aw-toast-detail')?.textContent
    assert(type === 'auth' ? detail === message : detail?.startsWith(`diagnostic-${type}:`) && detail.endsWith('…'), 'Toast did not show the diagnostic within the display limit')
    assert(loggedErrors.at(-1)?.includes(message), 'Connection diagnostic was lost in logs')
    assert(text.scrollWidth <= text.clientWidth, `${type}: diagnostic overflowed`)
    const box = notification.getBoundingClientRect()
    const buttonBox = notification.querySelector('button')!.getBoundingClientRect()
    const textBox = text.getBoundingClientRect()
    const center = (rect: DOMRect) => (rect.top + rect.bottom) / 2
    assert(Math.abs(center(box) - center(buttonBox)) <= 1 && Math.abs(center(box) - center(textBox)) <= 1, `${type}: notification is not vertically centered`)
  }
  await clearNotifications()
  const message = 'timeout: endpoint unreachable api_key=private-value'
  showError('连接失败，请检查网络和模型设置后重试', message); await tick()
  assert(document.querySelector('[role="alert"] .aw-toast-detail')?.textContent?.includes('endpoint unreachable') && loggedErrors.at(-1)?.includes('endpoint unreachable'), 'Connection reason must be visible and logged')
  assert(!document.querySelector('[role="alert"]')?.textContent?.includes('private-value'), 'Toast exposed credentials')
  assert(!loggedErrors.at(-1)?.includes('private-value'), 'Toast logging exposed credentials')
  await clearNotifications()
  showToast('info', '设置已保存'); await tick()
  const shortToast = document.querySelector('.aw-toast[role="status"]')!
  const shortText = shortToast.querySelector('.aw-toast-message')!.getBoundingClientRect()
  const shortBox = shortToast.getBoundingClientRect()
  assert(Math.abs((shortText.top + shortText.bottom) - (shortBox.top + shortBox.bottom)) <= 2, 'Single-line toast is not vertically centered')
  await clearNotifications()
  showError('连接失败，请检查网络和模型设置后重试', providerMessage); await tick()
  return 'Verified settings model management, ChatGPT sign-in/cancel/reconnect, plan confirmation, discovered model selection, usage action, credential isolation and diagnostic layout.'
}
