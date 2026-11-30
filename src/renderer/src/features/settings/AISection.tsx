import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, Trash2 } from 'lucide-react'
import type { SectionProps } from './AppSettings'
import { Button, Input, Select } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { API_KEY_CHANGED_EVENT } from '../../constants'
import { showError, showToast } from '../../utils/toastManager'
import { useModelCatalog } from '../../modelProviders'
import { GUI_MODEL_APIS, type ProviderView } from '../../../../shared/model-catalog'
import type { ProviderConfiguration } from '../../../../shared/model-configuration'
import { CHATGPT_PROVIDER_ID } from '../../../../shared/chatgpt'
import { ChatGPTAccountPanel } from './ChatGPTAccountPanel'
import { AuxiliaryModelsPanel } from './AuxiliaryModelsPanel'
import { ProviderKeyPanel } from './ProviderKeyPanel'
import { ProviderModelsPanel } from './ProviderModelsPanel'
import './ai-settings.css'

const NEW_PROVIDER = '__new_provider__'

export default function AISection(props: SectionProps) {
  return <ProjectAISettings key={props.rootPath} {...props} />
}

function ProjectAISettings({ settings, onPatch, rootPath }: SectionProps) {
  const { providers, loading, error } = useModelCatalog()
  const servicesId = useId()
  const detailId = useId()
  const detailTitleId = useId()
  const [selectedService, setSelectedService] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const mounted = useRef(false)
  const directoryRef = useRef<HTMLDivElement>(null)
  const detailTitle = useRef<HTMLHeadingElement>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useLayoutEffect(() => {
    if (selectedService) { detailTitle.current?.focus(); return }
    const previous = returnFocus.current
    if (!previous) return
    returnFocus.current = null
    const target = previous.getClientRects().length ? previous : directoryRef.current?.querySelector('button')
    target?.focus()
  }, [selectedService])
  const openDetails = (id: string, trigger: HTMLButtonElement | null) => {
    returnFocus.current = trigger
    if (id === selectedService) detailTitle.current?.focus()
    else setSelectedService(id)
  }
  const provider = providers.find(item => item.id === selectedService)
  const services = providers.filter(item => item.configured || item.isCustom)
  const directory = providers.filter(item => !item.configured && !item.isCustom)
  const addOptions = [
    ...directory.filter(item => item.id === CHATGPT_PROVIDER_ID).map(item => ({ value: item.id, label: item.name, group: '订阅服务' })),
    ...directory.filter(item => item.id !== CHATGPT_PROVIDER_ID).map(item => ({ value: item.id, label: item.name, group: '内置服务' })),
    { value: NEW_PROVIDER, label: '创建自定义服务商', group: '自定义' },
  ]

  const mutate = async (id: string, change: (config: ProviderConfiguration) => ProviderConfiguration | null) => {
    if (!rootPath) return false
    try {
      const current = await window.electronAPI.getModelConfig(rootPath, id) ?? {}
      await window.electronAPI.updateModelConfig(rootPath, id, change(current))
      window.dispatchEvent(new Event('qings:models-changed'))
      return true
    } catch (cause) { if (mounted.current) showError('模型配置保存失败', cause); return false }
  }
  const createProvider = async (id: string, config: ProviderConfiguration) => {
    if (providers.some(item => item.id === id)) { showToast('error', '服务商 ID 已存在'); return }
    if (!await mutate(id, () => config) || !mounted.current) return
    onPatch({ defaultProvider: id, defaultModel: '' })
    setSelectedService(current => current === NEW_PROVIDER ? id : current)
  }
  const deleteProvider = async (target: ProviderView) => {
    if (!rootPath || deleting || !target.isCustom || !window.confirm(`删除服务商“${target.name}”及其模型配置？`)) return
    setDeleting(true)
    try {
      const removed = await mutate(target.id, () => null)
      if (!removed) return
      if (mounted.current && settings.defaultProvider === target.id) {
        const fallback = providers.find(item => item.id !== target.id)
        onPatch({ defaultProvider: fallback?.id ?? 'openai', defaultModel: fallback?.models[0]?.id ?? '' })
      }
      setSelectedService(current => current === target.id ? null : current)
      if (!await window.electronAPI.deleteApiKey(rootPath, target.id)) throw new Error('无法清除服务商密钥')
      window.dispatchEvent(new CustomEvent(API_KEY_CHANGED_EVENT, { detail: { endpoint: target.id } }))
    } catch (cause) { showError('服务商密钥清理失败', cause) }
    finally { setDeleting(false) }
  }

  return <div className="aw-settings-page aw-ai-settings-page" data-detail-open={!!selectedService}>
    <header className="aw-page-heading"><h2>AI 设置</h2></header>
    {rootPath && <div className="aw-ai-workspace">
      <div className="aw-ai-overview">
        <AuxiliaryModelsPanel settings={settings} onPatch={onPatch} rootPath={rootPath} />
        <section className="aw-ai-group" aria-labelledby={servicesId}>
          <div className="aw-ai-group-heading">
            <h3 id={servicesId}>模型服务</h3>
            <div ref={directoryRef}>
              <DropdownSelect value="" compact add placeholder="添加服务商" options={addOptions}
                onChange={id => openDetails(id, directoryRef.current?.querySelector('button') ?? null)} disabled={loading && !providers.length} />
            </div>
          </div>
          {services.length ? <ul className="aw-ai-list aw-ai-service-list">
            {services.map(item => {
              const isChatGPT = item.id === CHATGPT_PROVIDER_ID
              const status = item.configured ? isChatGPT ? '账号已授权' : '密钥已保存' : '未配置密钥'
              const selection = settings.selectedModels?.[item.id] ?? item.selectedModels ?? []
              const count = item.configured ? item.models.filter(model => selection.includes(model.id)).length : 0
              const active = selectedService === item.id
              return <li key={item.id} className="aw-ai-service-row" data-selected={active}>
                <span className="aw-ai-service-name truncate">{item.name}</span>
                <span className="aw-ai-service-state" data-configured={item.configured}><i aria-hidden="true" />{status}</span>
                <span className="aw-ai-service-count">已启用 {count} 个模型</span>
                <Button variant="secondary" aria-label={`配置服务商 ${item.name}`} aria-expanded={active} aria-controls={active ? detailId : undefined}
                  onClick={event => openDetails(item.id, event.currentTarget)}>配置</Button>
              </li>
            })}
          </ul> : <p className="aw-ai-empty" role="status">{loading ? '正在读取模型配置…' : error || '暂无已配置的服务商'}</p>}
        </section>
      </div>
      {selectedService && <aside className="aw-ai-service-detail" key={selectedService} id={detailId} aria-labelledby={detailTitleId}
        onKeyDown={event => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.defaultPrevented) return
          event.preventDefault(); event.stopPropagation(); setSelectedService(null)
        }}>
        <header className="aw-ai-group-heading aw-ai-detail-heading">
          <h3 ref={detailTitle} id={detailTitleId} tabIndex={-1}>{selectedService === NEW_PROVIDER ? '创建自定义服务商' : provider?.name ?? selectedService}</h3>
          <Button onClick={() => setSelectedService(null)}><ChevronLeft size={15} aria-hidden="true" />返回</Button>
        </header>
        {selectedService === NEW_PROVIDER ? <NewProviderForm onCreate={createProvider} /> : provider ? <div className="aw-ai-provider-detail">
          {provider.id === CHATGPT_PROVIDER_ID ? <div role="region" aria-label="ChatGPT 账号设置"><ChatGPTAccountPanel rootPath={rootPath} /></div>
            : <ProviderKeyPanel rootPath={rootPath} provider={provider.id} configured={provider.configured} />}
          <ProviderModelsPanel provider={provider} canEdit={provider.id !== CHATGPT_PROVIDER_ID} rootPath={rootPath} settings={settings} onPatch={onPatch}
            mutate={async change => await mutate(provider.id, change) && mounted.current} />
          {provider.isCustom && <div className="aw-ai-provider-actions">
            <Button variant="danger" disabled={deleting} onClick={() => { void deleteProvider(provider) }}><Trash2 size={15} aria-hidden="true" />删除服务商</Button>
          </div>}
        </div> : <p className="aw-ai-empty" role="status">{error || '正在读取服务商…'}</p>}
      </aside>}
    </div>}
  </div>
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
  return <form className="aw-ai-editor" onSubmit={submit}>
    <label>服务商 ID<Input value={id} placeholder="服务商 ID（小写字母）" disabled={saving} onChange={event => setId(event.target.value)} /></label>
    <label>请求地址<Input value={baseUrl} placeholder="https://example.com/v1" disabled={saving} onChange={event => setBaseUrl(event.target.value)} /></label>
    <label>默认 API 类型<Select value={api} disabled={saving} onChange={event => setApi(event.target.value)}>
      {GUI_MODEL_APIS.map(option => <option key={option} value={option}>{option}</option>)}
    </Select></label>
    <div className="aw-ai-form-actions"><Button type="submit" variant="primary" disabled={saving || !id.trim() || !baseUrl.trim()}>创建</Button></div>
  </form>
}
