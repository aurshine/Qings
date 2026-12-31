import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Brain, Bot, ChevronLeft, ChevronRight, Layers, Server, SlidersHorizontal, Trash2 } from 'lucide-react'
import type { SectionProps } from './AppSettings'
import { Button, Input, SegmentedControl, Select } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { API_KEY_CHANGED_EVENT } from '../../constants'
import { showError, showToast } from '../../utils/toastManager'
import { useModelCatalog } from '../../modelProviders'
import { GUI_MODEL_APIS, type ProviderView } from '../../../../shared/model-catalog'
import type { ProviderConfiguration } from '../../../../shared/model-configuration'
import { CHATGPT_PROVIDER_ID } from '../../../../shared/chatgpt'
import { ChatGPTAccountPanel } from './ChatGPTAccountPanel'
import { MemoryPanel } from './MemoryPanel'
import { AuxiliaryModelsPanel } from './AuxiliaryModelsPanel'
import { ProviderKeyPanel } from './ProviderKeyPanel'
import { ProviderModelsPanel } from './ProviderModelsPanel'
import './ai-settings.css'

const NEW_PROVIDER = '__new_provider__'
const configWrites = new Map<string, Promise<boolean>>()
const AI_TABS = [
  { value: 'services', label: '模型服务', icon: <Server size={16} aria-hidden="true" /> },
  { value: 'auxiliary', label: '辅助模型', icon: <Layers size={16} aria-hidden="true" /> },
  { value: 'memory', label: '自主记忆', icon: <Brain size={16} aria-hidden="true" /> },
] as const
interface ServiceRoute { id: string; detailOpen: boolean }

export default function AISection(props: SectionProps) {
  return <ProjectAISettings key={props.rootPath} {...props} />
}

function ProjectAISettings({ settings, onPatch, rootPath }: SectionProps) {
  const { providers, loading, error } = useModelCatalog()
  const servicesId = useId()
  const detailTitleId = useId()
  const [tab, setTab] = useState<typeof AI_TABS[number]['value']>('services')
  const [openMemoryTask, setOpenMemoryTask] = useState(false)
  const [serviceRoute, setServiceRoute] = useState<ServiceRoute | null>(null)
  const [detailRevision, setDetailRevision] = useState(0)
  const [deleting, setDeleting] = useState(false)
  const mounted = useRef(false)
  const addProviderButton = useRef<HTMLDivElement>(null)
  const detailTitle = useRef<HTMLHeadingElement>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const services = providers.filter(item => item.configured || item.isCustom)
  const directory = providers.filter(item => !item.configured && !item.isCustom)
  const initialService = (services.find(item => item.id === settings.defaultProvider) ?? services[0])?.id
  const activeId = serviceRoute?.id ?? initialService
  const detailOpen = serviceRoute?.detailOpen ?? false
  const provider = providers.find(item => item.id === activeId)
  const addOptions = [
    ...directory.filter(item => item.id === CHATGPT_PROVIDER_ID).map(item => ({ value: item.id, label: item.name, group: '订阅服务' })),
    ...directory.filter(item => item.id !== CHATGPT_PROVIDER_ID).map(item => ({ value: item.id, label: item.name, group: '内置服务' })),
    { value: NEW_PROVIDER, label: '创建自定义服务商', group: '自定义' },
  ]

  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (initialService) setServiceRoute(current => current ?? { id: initialService, detailOpen: false })
  }, [initialService])
  useLayoutEffect(() => {
    if (detailOpen) { detailTitle.current?.focus(); return }
    const previous = returnFocus.current
    if (!previous) return
    returnFocus.current = null
    const target = previous.getClientRects().length ? previous : addProviderButton.current?.querySelector('button')
    target?.focus()
  }, [activeId, detailOpen])

  const openService = (id: string, trigger: HTMLButtonElement | null) => {
    returnFocus.current = trigger
    if (detailOpen && id === activeId) detailTitle.current?.focus()
    else setServiceRoute({ id, detailOpen: true })
  }
  const closeService = () => {
    const id = activeId === NEW_PROVIDER ? initialService : activeId
    setServiceRoute(id ? { id, detailOpen: false } : null)
    setDetailRevision(revision => revision + 1)
  }
  const mutate = (id: string, change: (config: ProviderConfiguration) => ProviderConfiguration | null) => {
    if (!rootPath) return Promise.resolve(false)
    const save = async () => {
      try {
        const current = await window.electronAPI.getModelConfig(rootPath, id) ?? {}
        await window.electronAPI.updateModelConfig(rootPath, id, change(current))
        window.dispatchEvent(new Event('qings:models-changed'))
        return true
      } catch (cause) { if (mounted.current) showError('模型配置保存失败', cause); return false }
    }
    // Keep each provider's read and write together across settings navigation.
    const key = JSON.stringify([rootPath, id])
    const pending = configWrites.get(key)
    const write = pending ? pending.then(save) : save()
    configWrites.set(key, write)
    return write.finally(() => { if (configWrites.get(key) === write) configWrites.delete(key) })
  }
  const createProvider = async (id: string, config: ProviderConfiguration) => {
    if (providers.some(item => item.id === id)) { showToast('error', '服务商 ID 已存在'); return }
    if (!await mutate(id, current => {
      if (Object.keys(current).length) throw new Error('服务商 ID 已存在')
      return config
    }) || !mounted.current) return
    onPatch({ defaultProvider: id, defaultModel: '' })
    setServiceRoute(current => current?.id === NEW_PROVIDER ? { id, detailOpen: true } : current)
  }
  const deleteProvider = async (target: ProviderView) => {
    if (!rootPath || deleting || !target.isCustom || !window.confirm(`删除服务商“${target.name}”及其模型配置？`)) return
    setDeleting(true)
    try {
      if (!await mutate(target.id, () => null)) return
      if (mounted.current) {
        if (settings.defaultProvider === target.id) {
          const fallback = providers.find(item => item.id !== target.id)
          onPatch({ defaultProvider: fallback?.id ?? 'openai', defaultModel: fallback?.models[0]?.id ?? '' })
        }
        const nextService = services.find(item => item.id !== target.id)
        setServiceRoute(current => current?.id === target.id ? nextService ? { id: nextService.id, detailOpen: false } : null : current)
      }
      if (!await window.electronAPI.deleteApiKey(rootPath, target.id)) throw new Error('无法清除服务商密钥')
      window.dispatchEvent(new CustomEvent(API_KEY_CHANGED_EVENT, { detail: { endpoint: target.id } }))
    } catch (cause) { showError('服务商密钥清理失败', cause) }
    finally { if (mounted.current) setDeleting(false) }
  }

  return <div className="aw-settings-page aw-ai-settings-page">
    <header className="aw-page-heading"><h2>AI 设置</h2></header>
    {rootPath && <>
      <div className="aw-ai-tabs"><SegmentedControl label="AI 设置分类" value={tab} options={[...AI_TABS]} onChange={value => { setOpenMemoryTask(false); setTab(value) }} /></div>
      {tab === 'memory' ? <MemoryPanel settings={settings} onPatch={onPatch} rootPath={rootPath}
        onModels={() => { setOpenMemoryTask(true); setTab('auxiliary') }} /> : tab === 'auxiliary' ? <div className="aw-ai-auxiliary-page">
        <AuxiliaryModelsPanel initialTask={openMemoryTask ? 'memory' : undefined} settings={settings} onPatch={onPatch} rootPath={rootPath} />
      </div> : <div className="aw-ai-workspace" data-detail-open={detailOpen}>
        <nav className="aw-ai-service-directory" aria-labelledby={servicesId}>
          <div className="aw-ai-group-heading aw-ai-directory-heading">
            <h3 id={servicesId}>服务商</h3>
            <div ref={addProviderButton}>
              <DropdownSelect value="" compact add placeholder="添加服务商" options={addOptions}
                onChange={id => openService(id, addProviderButton.current?.querySelector('button') ?? null)} disabled={loading && !providers.length} />
            </div>
          </div>
          {services.length ? <ul className="aw-ai-service-list">
            {services.map(item => {
              const active = activeId === item.id
              const selection = settings.selectedModels?.[item.id] ?? item.selectedModels ?? []
              const count = item.models.filter(model => selection.includes(model.id)).length
              const status = item.configured ? item.id === CHATGPT_PROVIDER_ID ? '已授权' : '已配置' : '未配置密钥'
              const Icon = item.id === CHATGPT_PROVIDER_ID ? Bot : item.isCustom ? SlidersHorizontal : Server
              return <li key={item.id} className="aw-ai-service-row">
                <Button className="aw-ai-service-button" aria-label={`配置服务商 ${item.name}`} aria-current={active || undefined} aria-describedby={`${servicesId}-${item.id}`}
                  onClick={event => openService(item.id, event.currentTarget)}>
                  <span className="aw-ai-service-icon"><Icon size={17} aria-hidden="true" /></span>
                  <span className="aw-ai-service-copy">
                    <span className="aw-ai-service-name truncate">{item.name}</span>
                    <span id={`${servicesId}-${item.id}`} className="aw-ai-service-meta"><span className="aw-ai-service-state" data-configured={item.configured}>
                      <i aria-hidden="true" />{status}</span>{item.configured && <span>· 已启用 {count} 个</span>}</span>
                  </span>
                  <ChevronRight className="aw-ai-service-chevron" size={15} aria-hidden="true" />
                </Button>
              </li>
            })}
          </ul> : <p className="aw-ai-directory-empty" role="status">{loading ? '正在读取模型配置…' : error || '暂无服务商'}</p>}
        </nav>
        {activeId ? <div className="aw-ai-service-detail" key={`${activeId}:${detailRevision}`} role="region" aria-labelledby={detailTitleId}
          onKeyDown={event => {
            if (!detailOpen || event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.defaultPrevented) return
            event.preventDefault(); event.stopPropagation(); closeService()
          }}>
          <header className="aw-ai-detail-heading">
            <Button className="aw-ai-back" onClick={closeService}><ChevronLeft size={16} aria-hidden="true" />服务商列表</Button>
            <h3 ref={detailTitle} id={detailTitleId} tabIndex={-1}>{activeId === NEW_PROVIDER ? '创建自定义服务商' : provider?.name ?? activeId}</h3>
          </header>
          {activeId === NEW_PROVIDER ? <NewProviderForm onCreate={createProvider} /> : provider ? <ProviderDetails
            provider={provider} rootPath={rootPath} settings={settings} onPatch={onPatch}
            mutate={async change => await mutate(provider.id, change) && mounted.current} deleting={deleting} onDelete={() => { void deleteProvider(provider) }}
          /> : <p className="aw-ai-empty" role="status">{error || '正在读取服务商…'}</p>}
        </div> : null}
      </div>}
    </>}
  </div>
}

interface ProviderDetailsProps extends Omit<SectionProps, 'rootPath'> {
  rootPath: string
  provider: ProviderView
  mutate: (change: (config: ProviderConfiguration) => ProviderConfiguration | null) => Promise<boolean>
  deleting: boolean
  onDelete: () => void
}

function ProviderDetails({ provider, rootPath, settings, onPatch, mutate, deleting, onDelete }: ProviderDetailsProps) {
  const isChatGPT = provider.id === CHATGPT_PROVIDER_ID
  const [tab, setTab] = useState<'models' | 'connection'>(provider.configured ? 'models' : 'connection')
  return <>
    <div className="aw-ai-provider-tabs"><SegmentedControl label="服务商设置" value={tab} onChange={setTab} options={[
      { value: 'models', label: '模型' }, { value: 'connection', label: isChatGPT ? '账号' : '连接' },
    ]} /></div>
    {isChatGPT && provider.error && <p role="status" className="text-sm aw-text-muted">
      模型列表刷新失败，{provider.error}{provider.models.length > 0 && '。当前显示缓存的模型列表'}
    </p>}
    {isChatGPT && provider.lastRefreshedAt && tab === 'connection' && <p className="text-sm aw-text-muted">
      模型列表上次更新于 {new Date(provider.lastRefreshedAt).toLocaleString()}
    </p>}
    <div hidden={tab !== 'models'}><ProviderModelsPanel {...{ provider, rootPath, settings, onPatch, mutate }} canEdit={!isChatGPT} /></div>
    {isChatGPT ? <div className="aw-ai-surface" role="region" aria-label="ChatGPT 账号设置" hidden={tab !== 'connection'}>
      <ChatGPTAccountPanel rootPath={rootPath} />
    </div> : tab === 'connection' && <div className="aw-ai-connection">
      <ProviderKeyPanel rootPath={rootPath} provider={provider.id} configured={provider.configured} />
      {provider.isCustom && <div className="aw-ai-provider-actions">
        <Button variant="danger" disabled={deleting} onClick={onDelete}><Trash2 size={15} aria-hidden="true" />删除服务商</Button>
      </div>}
    </div>}
  </>
}

function NewProviderForm({ onCreate }: { onCreate: (id: string, config: ProviderConfiguration) => Promise<void> }) {
  const [id, setId] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [api, setApi] = useState(GUI_MODEL_APIS[0])
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving || !id.trim() || !baseUrl.trim()) return
    setSaving(true)
    try { await onCreate(id.trim(), { baseUrl: baseUrl.trim(), api, models: [] }) }
    finally { setSaving(false) }
  }
  return <form className="aw-ai-editor aw-ai-surface" onSubmit={submit}>
    <div className="aw-ai-form-grid">
      <label>服务商 ID<Input aria-label="服务商 ID" value={id} disabled={saving} onChange={event => setId(event.target.value)} /></label>
      <label>默认 API 类型<Select value={api} disabled={saving} onChange={event => setApi(event.target.value)}>
        {GUI_MODEL_APIS.map(option => <option key={option} value={option}>{option}</option>)}
      </Select></label>
      <label className="aw-ai-field-wide">请求地址<Input aria-label="请求地址" value={baseUrl} placeholder="https://example.com/v1" disabled={saving} onChange={event => setBaseUrl(event.target.value)} /></label>
    </div>
    <div className="aw-ai-form-actions"><Button type="submit" variant="primary" disabled={saving || !id.trim() || !baseUrl.trim()}>创建</Button></div>
  </form>
}
