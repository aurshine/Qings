import { Button, Input, Select, IconButton } from '../../components/ui/controls'
import React from 'react'
import {
  Check,
  Eye,
  KeyRound,
  Plus,
  Trash2,
  Unplug,
} from 'lucide-react'
import type { SectionProps } from './AppSettings'
import {
  API_KEY_CHANGED_EVENT,
} from '../../constants'
import { showToast } from '../../utils/toastManager'
import { ModelSelect } from '../../components/ModelSelect'
import { useModelCatalog } from '../../modelProviders'
import { GUI_MODEL_APIS } from '../../../../shared/model-catalog'
import { withModelReasoningSetting } from '../../../../shared/ai-settings'
import { CHATGPT_PROVIDER_ID } from '../../../../shared/chatgpt'
import { ChatGPTAccountPanel } from './ChatGPTAccountPanel'

const NEW_PROVIDER_VALUE = '__new_provider__'

const defaultApiKeyReference = (provider: string) => `$${provider.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}_API_KEY`

const AISection: React.FC<SectionProps> = ({ settings, onPatch, rootPath }) => {
  const currentModel = settings.defaultModel?.trim() ?? ''
  const currentEndpoint = settings.defaultProvider?.trim() || 'openai'
  const { providers, loading: catalogLoading, error: catalogError } = useModelCatalog()

  const [managedEndpoint, setManagedEndpoint] = React.useState(currentEndpoint)
  React.useEffect(() => { setManagedEndpoint(currentEndpoint) }, [currentEndpoint, rootPath])
  const managedProvider = providers.find(provider => provider.id === managedEndpoint)
  const isChatGPT = managedEndpoint === CHATGPT_PROVIDER_ID
  const [apiKey, setApiKeyInput] = React.useState('')
  const [showKey, setShowKey] = React.useState(false)
  const [keyLoaded, setKeyLoaded] = React.useState(false)
  const keySaved = !isChatGPT && Boolean(managedProvider?.configured)
  const [saving, setSaving] = React.useState(false)
  const [modelInput, setModelInput] = React.useState('')
  const [modelApiInput, setApiInput] = React.useState('openai-completions')
  const [modelBaseUrlInput, setModelBaseUrlInput] = React.useState('')
  const [editingModel, setEditingModel] = React.useState<{ rootPath: typeof rootPath; provider: string; id: string } | null>(null)
  const activeRoot = React.useRef(rootPath)
  activeRoot.current = rootPath
  const [providerNameInput, setProviderNameInput] = React.useState('')
  const [providerEndpointInput, setProviderEndpointInput] = React.useState('')
  const [providerApiInput, setProviderApiInput] = React.useState('openai-completions')
  const keyRefreshIdRef = React.useRef(0)
  const modelEditRevision = React.useRef(0)
  const deletingProviderRef = React.useRef(false)
  const [deletingProvider, setDeletingProvider] = React.useState(false)
  const selectionRef = React.useRef({ managedEndpoint, currentEndpoint, providers })
  selectionRef.current = { managedEndpoint, currentEndpoint, providers }

  React.useEffect(() => {
    if (managedProvider) setApiInput(managedProvider.api ?? managedProvider.models[0]?.api ?? 'openai-completions')
  }, [managedProvider?.id])

  React.useEffect(() => {
    if (!catalogLoading && managedEndpoint !== NEW_PROVIDER_VALUE && !providers.some(provider => provider.id === managedEndpoint)) {
      setManagedEndpoint(providers[0]?.id ?? 'openai')
    }
  }, [managedEndpoint, providers, catalogLoading])

  const keyProvider = isChatGPT ? undefined : managedProvider?.id
  React.useLayoutEffect(() => {
    setApiKeyInput(keyProvider && !keySaved ? defaultApiKeyReference(keyProvider) : '')
    setShowKey(false)
    setKeyLoaded(false)
    return () => { keyRefreshIdRef.current += 1 }
  }, [keyProvider, keySaved, rootPath])
  const providerOptions = [
    ...[
      ...providers.filter(provider => provider.id === CHATGPT_PROVIDER_ID),
      ...providers.filter(provider => provider.id !== CHATGPT_PROVIDER_ID && !provider.isCustom),
      ...providers.filter(provider => provider.id !== CHATGPT_PROVIDER_ID && provider.isCustom),
    ].map(provider => ({
      value: provider.id,
      label: provider.name,
      provider: provider.id === CHATGPT_PROVIDER_ID ? '订阅服务' : provider.isCustom ? '自定义 Provider' : '内置',
      description: provider.id,
      action: provider.isCustom ? {
        label: `删除 Provider ${provider.name}`,
        icon: <Trash2 size={16} />,
        onClick: () => { void handleDeleteProvider(provider.id) },
        disabled: deletingProvider,
      } : undefined,
    })),
    {
      value: NEW_PROVIDER_VALUE,
      label: '添加自定义 Provider…',
      provider: '新建',
      description: '配置标识、请求地址与 API 类型',
    },
  ]

  const mutateConfig = async (provider: string, change: (config: import('../../../../shared/model-configuration').ProviderConfiguration) => import('../../../../shared/model-configuration').ProviderConfiguration | null) => {
    if (!rootPath) return
    try {
      const current = await window.electronAPI.getModelConfig(rootPath, provider) ?? {}
      await window.electronAPI.updateModelConfig(rootPath, provider, change(current))
      if (activeRoot.current !== rootPath) return false
      window.dispatchEvent(new Event('qings:models-changed'))
      return true
    } catch (error) { showToast('error', error instanceof Error ? error.message : '模型配置保存失败'); return false }
  }

  const handleProviderSelect = (endpoint: string) => {
    modelEditRevision.current += 1
    setManagedEndpoint(endpoint)
    setModelInput('')
    setModelBaseUrlInput('')
    setEditingModel(null)
    const provider = providers.find(item => item.id === endpoint)
    if (provider) setApiInput(provider.api ?? provider.models[0]?.api ?? 'openai-completions')
  }

  const handleAddProvider = async () => {
    const id = providerNameInput.trim()
    const baseUrl = providerEndpointInput.trim()
    if (providers.some(provider => provider.id === id)) { showToast('error', 'Provider ID 已存在'); return }
    if (await mutateConfig(id, () => ({ baseUrl, api: providerApiInput, models: [] }))) {
      setManagedEndpoint(id)
      onPatch({ defaultProvider: id, defaultModel: '' })
      setProviderNameInput(''); setProviderEndpointInput('')
    }
  }
  const handleDeleteProvider = async (id: string) => {
    const provider = providers.find(item => item.id === id)
    if (deletingProviderRef.current || !provider?.isCustom || !window.confirm(`删除 Provider“${provider.name}”及其模型配置？`)) return
    deletingProviderRef.current = true
    setDeletingProvider(true)
    try {
      if (!await mutateConfig(id, () => null)) return
      const selection = selectionRef.current
      const fallback = selection.providers.find(provider => provider.id !== id)
      if (selection.managedEndpoint === id) {
        modelEditRevision.current += 1
        setManagedEndpoint(fallback?.id ?? 'openai')
        setModelInput('')
        setModelBaseUrlInput('')
        setEditingModel(null)
      }
      if (selection.currentEndpoint === id) onPatch({ defaultProvider: fallback?.id ?? 'openai', defaultModel: fallback?.models[0]?.id ?? '' })
      await window.electronAPI.deleteApiKey(rootPath, id)
      if (activeRoot.current === rootPath) window.dispatchEvent(new CustomEvent(API_KEY_CHANGED_EVENT, { detail: { endpoint: id } }))
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Provider 密钥清理失败')
    } finally {
      deletingProviderRef.current = false
      setDeletingProvider(false)
    }
  }
  const handleAddModel = async () => {
    if (!managedProvider || !modelInput.trim()) return
    const id = modelInput.trim()
    if (await mutateConfig(managedProvider.id, config => {
      const models = config.models ?? []
      const source = editingModel?.rootPath === rootPath && editingModel?.provider === managedProvider.id
        ? models.find(model => model.id === editingModel.id)
        : undefined
      const model = { ...models.find(model => model.id === id), ...source, id, api: modelApiInput }
      const baseUrl = modelBaseUrlInput.trim()
      if (baseUrl) model.baseUrl = baseUrl
      else delete model.baseUrl
      return { ...config, models: [...(config.models ?? []).filter(model => model.id !== id), model] }
    })) {
      onPatch({ defaultModel: id, defaultProvider: managedProvider.id })
      setModelInput(''); setModelBaseUrlInput(''); setEditingModel(null)
    }
  }
  const handleRemoveModel = async (id: string) => {
    if (!managedProvider) return
    if (!await mutateConfig(managedProvider.id, config => ({ ...config, models: (config.models ?? []).filter(model => model.id !== id) }))) return
    if (currentModel === id && currentEndpoint === managedProvider.id) onPatch({ defaultModel: managedProvider.models.find(model => model.id !== id)?.id ?? '' })
    onPatch({ modelThinkingLevels: withModelReasoningSetting(settings, managedProvider.id, id, 'auto'), selectedModels: { ...settings.selectedModels, [managedProvider.id]: (settings.selectedModels?.[managedProvider.id] ?? []).filter(modelId => modelId !== id) } })
  }

  const handleEditModel = async (model: NonNullable<typeof managedProvider>['models'][number]) => {
    const revision = ++modelEditRevision.current
    setEditingModel(managedProvider ? { rootPath, provider: managedProvider.id, id: model.id } : null)
    setModelInput(model.id)
    setApiInput(model.api)
    setModelBaseUrlInput(model.baseUrl)
    if (rootPath && managedProvider) {
      try {
        const config = await window.electronAPI.getModelConfig(rootPath, managedProvider.id)
        if (activeRoot.current === rootPath && modelEditRevision.current === revision) {
          const definition = config?.models?.find(item => item.id === model.id)
          setModelBaseUrlInput(definition?.baseUrl ?? '')
        }
      } catch (error) { showToast('error', error instanceof Error ? error.message : '读取模型配置失败') }
    }
  }

  const handleSaveKey = async () => {
    if (!managedProvider || !apiKey.trim()) return
    setSaving(true)
    const result = await window.electronAPI.setApiKey(rootPath, managedProvider.id, apiKey.trim())
    if (activeRoot.current !== rootPath) return
    if (result.ok) {
      setApiKeyInput('')
      setShowKey(false)
      setKeyLoaded(false)
      window.dispatchEvent(new CustomEvent(API_KEY_CHANGED_EVENT, { detail: { endpoint: managedProvider.id } }))
    } else {
      showToast('error', result.error ?? 'API Key 保存失败')
    }
    setSaving(false)
  }

  const handleClearKey = async () => {
    if (!managedProvider) return
    if (!await window.electronAPI.deleteApiKey(rootPath, managedProvider.id)) { showToast('error', 'API Key 清除失败'); return }
    setApiKeyInput(defaultApiKeyReference(managedProvider.id))
    setShowKey(false)
    setKeyLoaded(false)
    window.dispatchEvent(new CustomEvent(API_KEY_CHANGED_EVENT, { detail: { endpoint: managedProvider.id } }))
  }

  const handleViewKey = async () => {
    if (!managedProvider) return
    if (showKey) {
      setShowKey(false)
      if (keyLoaded) {
        setApiKeyInput('')
        setKeyLoaded(false)
      }
      return
    }
    if (apiKey) {
      setShowKey(true)
      return
    }
    if (!keySaved) return
    const refreshId = keyRefreshIdRef.current
    const result = await window.electronAPI.getApiKey(rootPath, managedProvider.id)
    if (refreshId !== keyRefreshIdRef.current) return
    if (result.key) {
      setApiKeyInput(result.key)
      setKeyLoaded(true)
      setShowKey(true)
    }
  }

  const inputBaseClass = 'w-full'
  const sectionClass = 'aw-settings-card'
  const canAddManagedModel = Boolean(rootPath && managedProvider)

  return (
    <div className="aw-settings-page aw-ai-settings-page">
      <header className="aw-page-heading"><h2>AI 设置</h2><p>连接模型服务，为当前作品配置写作助手。</p></header>

      {catalogError && <p role="alert">{catalogError}</p>}
      {providers.length === 0 && catalogLoading ? <p role="status">正在读取模型配置…</p> : null}
      {(providers.length > 0 || (!catalogLoading && !catalogError)) && <div className="flex flex-col gap-5">
        <section className={sectionClass}>
          <div className="aw-settings-card-head">
            <div className="min-w-0">
              <h3 className="aw-settings-card-title">Provider</h3>
              <p className="aw-settings-card-description">选择模型服务，或添加支持多种 API 的服务</p>
            </div>
          </div>
          <ModelSelect value={managedEndpoint} options={providerOptions} onChange={handleProviderSelect} disabled={deletingProvider} placeholder="选择 Provider" />
          {managedProvider && <div className="aw-settings-inset mt-3 flex items-center gap-2 px-3 py-2 text-xs aw-text-muted"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" /><code className="truncate">{managedProvider.id}</code></div>}
          {managedEndpoint === NEW_PROVIDER_VALUE && <div className="aw-settings-inset mt-4 p-4">
            <div className="mb-3 text-sm font-medium">新建自定义 Provider</div>
            <div className="grid gap-2 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)_auto]">
              <Input value={providerNameInput} onChange={event => setProviderNameInput(event.target.value)} placeholder="Provider ID（小写字母）" className={inputBaseClass} />
              <Input value={providerEndpointInput} onChange={event => setProviderEndpointInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) handleAddProvider() }} placeholder="https://example.com/v1" className={inputBaseClass} />
              <Button variant="primary" type="button" onClick={handleAddProvider} disabled={!providerNameInput.trim() || !providerEndpointInput.trim()}><Plus size={15} />创建</Button>
            </div>
            <Select value={providerApiInput} onChange={event => setProviderApiInput(event.target.value)} className={`${inputBaseClass} mt-2`} aria-label="Provider 默认 API 类型">{GUI_MODEL_APIS.map(api => <option key={api} value={api}>{api}</option>)}</Select>
          </div>}
        </section>

        <section className={sectionClass}>
          <div className="aw-settings-card-head">
            <div className="min-w-0">
              <h3 className="aw-settings-card-title">{isChatGPT ? 'ChatGPT 账号' : 'API 密钥'}</h3>
              <p className="aw-settings-card-description">{isChatGPT ? '登录并授权使用 ChatGPT 套餐' : '密钥按 Provider 明文保存在项目 .Qings/.llm.yaml'}</p>
            </div>
          </div>
          {isChatGPT ? <ChatGPTAccountPanel rootPath={rootPath} catalogError={managedProvider?.error} /> : !managedProvider ? <div className="aw-settings-inset flex items-center gap-2 p-4 text-sm aw-text-muted"><Unplug size={17} />请先完成自定义 Provider 的添加</div> : <>
            <div className="aw-key-controls flex flex-wrap gap-2">
              <div className="aw-key-input min-w-0 flex-1"><Input type={showKey ? 'text' : 'password'} value={apiKey} onChange={event => { setApiKeyInput(event.target.value); setKeyLoaded(false) }} placeholder={keySaved ? '••••••••••••••••' : '输入 API Key 或 $环境变量名'} className={inputBaseClass} /></div>
              <Button type="button" variant="secondary" onClick={handleViewKey} disabled={!apiKey && !keySaved} aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}><Eye size={15} />{showKey ? '隐藏' : keySaved && !apiKey ? '读取' : '显示'}</Button>
              <Button variant="primary" type="button" onClick={handleSaveKey} disabled={!apiKey.trim() || saving}><KeyRound size={15} />{saving ? '保存中…' : '保存'}</Button>
              {keySaved && <Button type="button" variant="danger" onClick={handleClearKey}><Trash2 size={15} />清除</Button>}
            </div>
            <div className={`mt-3 flex items-center gap-2 text-xs ${keySaved ? 'text-success' : 'aw-text-muted'}`}><span className={`h-1.5 w-1.5 rounded-full ${keySaved ? 'bg-success' : 'bg-current'}`} />{keySaved ? '密钥已保存' : '尚未配置密钥'}</div>
            <p className="aw-settings-hint mt-1">也可输入 {defaultApiKeyReference(managedProvider.id)}；保存时读取环境变量并保存实际密钥。</p>
          </>}
        </section>

        <section className={sectionClass}>
          <div className="aw-settings-card-head">
            <div className="min-w-0">
              <h3 className="aw-settings-card-title">{managedProvider?.name ?? 'Provider'} · 模型</h3>
              <p className="aw-settings-card-description">{isChatGPT ? '登录后读取当前账号可用的模型，勾选后即可在聊天中使用' : '勾选的模型才会出现在聊天列表中；请求地址留空使用 Provider 默认地址'}</p>
            </div>
          </div>
          {!managedProvider ? <div className="aw-settings-inset rounded-xl p-4 text-sm aw-text-muted">添加 Provider 后即可配置模型</div> : <>
            {!isChatGPT && <><div className="flex gap-2"><Input value={modelInput} onChange={event => setModelInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && canAddManagedModel) handleAddModel() }} disabled={!canAddManagedModel} placeholder={canAddManagedModel ? '输入模型 ID，如 gpt-5.4-mini' : '请先保存此 Provider 的 API Key'} className={inputBaseClass} /><Button variant="primary" type="button" onClick={handleAddModel} disabled={!canAddManagedModel || !modelInput.trim()} className="shrink-0"><Plus size={15} />保存模型</Button></div>
            <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]"><Select value={modelApiInput} onChange={event => setApiInput(event.target.value)} className={inputBaseClass} aria-label="模型 API 类型">{GUI_MODEL_APIS.map(api => <option key={api} value={api}>{api}</option>)}</Select><Input value={modelBaseUrlInput} onChange={event => setModelBaseUrlInput(event.target.value)} placeholder={`请求地址（默认 ${managedProvider.baseUrl ?? managedProvider.models[0]?.baseUrl ?? ''}）`} className={inputBaseClass} /></div></>}
            <div key={managedProvider.id} className="aw-ai-model-list mt-3" role="region" aria-label="模型列表" tabIndex={0}>
              {managedProvider.models.length === 0 ? <div className="aw-settings-inset rounded-xl p-5 text-center text-sm aw-text-muted">尚未添加模型</div> : managedProvider.models.map(model => {
                const selected = settings.selectedModels?.[managedProvider.id] ?? []
                const active = selected.includes(model.id)
                return <div key={model.id} className={`aw-ai-model-card group border px-3.5 py-3 transition-all ${active ? 'border-accent/45 bg-accent/10' : 'border-transparent hover:border-default hover:bg-panel'}`}>
                  <div className="flex items-center gap-2">
                    <Button type="button" role="checkbox" aria-checked={active} disabled={!managedProvider.configured} className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onPatch({ selectedModels: { ...settings.selectedModels, [managedProvider.id]: active ? selected.filter(id => id !== model.id) : [...selected, model.id] } })}><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${active ? 'bg-accent text-on-accent' : 'border border-current opacity-25'}`}>{active && <Check size={13} strokeWidth={3} />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{model.name}</span><code className="mt-0.5 block truncate text-xs aw-text-muted">{model.id} · {model.api}</code></span></Button>
                    {!!model.isCustom && <Button type="button" variant="secondary" onClick={() => handleEditModel(model)} aria-label={`配置 ${model.id}`}>配置</Button>}
                    {!!model.isCustom && <IconButton label={`移除 ${model.id}`} type="button" onClick={() => handleRemoveModel(model.id)} className="rounded-lg p-2 text-muted opacity-0 transition-all hover:bg-danger/10 hover:text-danger group-hover:opacity-100 group-focus-within:opacity-100" aria-label={`移除 ${model.id}`}><Trash2 size={14} /></IconButton>}
                  </div>
                </div>
              })}
            </div>
          </>}
        </section>
      </div>}
    </div>
  )
}

export default AISection
