import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import type { ProviderView } from '../../../../shared/model-catalog'
import { GUI_MODEL_APIS } from '../../../../shared/model-catalog'
import type { ProviderConfiguration } from '../../../../shared/model-configuration'
import { withModelReasoningSetting } from '../../../../shared/ai-settings'
import { Button, IconButton, Input, Select } from '../../components/ui/controls'
import { showError } from '../../utils/toastManager'
import type { SectionProps } from './AppSettings'

interface ProviderModelsPanelProps extends Omit<SectionProps, 'rootPath'> {
  rootPath: string
  provider: ProviderView
  canEdit: boolean
  mutate: (change: (config: ProviderConfiguration) => ProviderConfiguration) => Promise<boolean>
}

interface ModelForm { sourceId?: string; id: string; api: string; baseUrl: string }

export function ProviderModelsPanel({ rootPath, settings, onPatch, provider, canEdit, mutate }: Readonly<ProviderModelsPanelProps>) {
  const headingId = useId()
  const [form, setForm] = useState<ModelForm | null>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const editRevision = useRef(0)
  const modelIdInput = useRef<HTMLInputElement>(null)
  const formOpen = form !== null
  const sourceId = form?.sourceId
  useLayoutEffect(() => () => { editRevision.current++ }, [])
  useLayoutEffect(() => { if (formOpen && !reading) modelIdInput.current?.focus() }, [formOpen, sourceId, reading])
  const selected = settings.selectedModels?.[provider.id] ?? []
  const providerApi = provider.api ?? provider.models[0]?.api ?? 'openai-completions'
  const providerUrl = provider.baseUrl ?? provider.models[0]?.baseUrl ?? ''

  const closeForm = () => { editRevision.current++; setReading(false); setForm(null) }
  const add = () => { closeForm(); setForm({ id: '', api: providerApi, baseUrl: '' }) }
  const edit = async (model: ProviderView['models'][number]) => {
    const revision = ++editRevision.current
    setForm({ sourceId: model.id, id: model.id, api: model.api, baseUrl: '' })
    setReading(true)
    try {
      const config = await window.electronAPI.getModelConfig(rootPath, provider.id)
      if (revision === editRevision.current) {
        const baseUrl = config?.models?.find(item => item.id === model.id)?.baseUrl ?? ''
        setForm({ sourceId: model.id, id: model.id, api: model.api, baseUrl })
      }
    } catch (error) {
      if (revision === editRevision.current) { closeForm(); showError('读取模型配置失败', error) }
    } finally { if (revision === editRevision.current) setReading(false) }
  }

  const save = async () => {
    if (!form || !form.id.trim() || reading || saving) return
    const id = form.id.trim()
    setSaving(true)
    try {
      if (await mutate(config => {
        const models = config.models ?? []
        const source = models.find(model => model.id === form.sourceId)
        const model = { ...models.find(model => model.id === id), ...source, id, api: form.api }
        const baseUrl = form.baseUrl.trim()
        if (baseUrl) model.baseUrl = baseUrl
        else delete model.baseUrl
        return { ...config, models: [...models.filter(item => item.id !== id), model] }
      })) {
        onPatch({ defaultModel: id, defaultProvider: provider.id })
        closeForm()
      }
    } finally { setSaving(false) }
  }

  const remove = async (id: string) => {
    setSaving(true)
    try {
      if (!await mutate(config => ({ ...config, models: (config.models ?? []).filter(model => model.id !== id) }))) return
      const wasDefault = settings.defaultProvider === provider.id && settings.defaultModel === id
      onPatch({
        ...(wasDefault ? { defaultModel: provider.models.find(model => model.id !== id)?.id ?? '' } : {}),
        selectedModels: { ...settings.selectedModels, [provider.id]: selected.filter(model => model !== id) },
        modelThinkingLevels: withModelReasoningSetting(settings, provider.id, id, 'auto'),
      })
      if (form?.sourceId === id) closeForm()
    } finally { setSaving(false) }
  }

  return <section className="aw-ai-group" aria-labelledby={headingId}>
    <div className="aw-ai-group-heading"><h3 id={headingId}>模型</h3>
      {canEdit && <Button variant="secondary" disabled={saving || !!form} onClick={add}><Plus size={15} aria-hidden="true" />添加模型</Button>}
    </div>
    {form && <form className="aw-ai-editor" onSubmit={event => { event.preventDefault(); void save() }}>
      <label>模型 ID<Input ref={modelIdInput} aria-label="模型 ID" value={form.id} placeholder="输入模型 ID" disabled={reading || saving} onChange={event => setForm({ ...form, id: event.target.value })} /></label>
      <label>API 类型<Select aria-label="模型 API 类型" value={form.api} disabled={reading || saving} onChange={event => setForm({ ...form, api: event.target.value })}>
        {[...new Set([...GUI_MODEL_APIS, form.api])].map(api => <option key={api} value={api}>{api}</option>)}
      </Select></label>
      <label>请求地址<Input aria-label="请求地址" value={form.baseUrl} placeholder={providerUrl ? `默认 ${providerUrl}` : '可选'} disabled={reading || saving} onChange={event => setForm({ ...form, baseUrl: event.target.value })} /></label>
      <div className="aw-ai-form-actions">
        <Button variant="secondary" disabled={saving} onClick={closeForm}>取消</Button>
        <Button type="submit" variant="primary" disabled={reading || saving || !form.id.trim()}>保存模型</Button>
      </div>
    </form>}
    {provider.models.length ? <div key={provider.id} className="aw-ai-list aw-ai-model-list" role="region" aria-label="模型列表" tabIndex={0}>
      {provider.models.map(model => {
        const checked = selected.includes(model.id)
        return <div className="aw-ai-model-card" key={model.id}>
          <Button role="checkbox" aria-checked={checked} disabled={!provider.configured || saving} className="aw-ai-model-check" onClick={() => onPatch({
            selectedModels: { ...settings.selectedModels, [provider.id]: checked ? selected.filter(id => id !== model.id) : [...selected, model.id] },
          })}>
            <span className="aw-ai-checkbox" aria-hidden="true">{checked && <Check size={12} strokeWidth={3} />}</span>
            <span className="truncate">{model.name}</span>
          </Button>
          {canEdit && model.isCustom && <div className="aw-ai-row-actions">
            <Button variant="secondary" aria-label={`配置 ${model.id}`} disabled={saving} onClick={() => { void edit(model) }}>配置</Button>
            <IconButton className="hover:text-danger" label={`移除 ${model.id}`} disabled={saving} onClick={() => { void remove(model.id) }}><Trash2 size={14} aria-hidden="true" /></IconButton>
          </div>}
        </div>
      })}
    </div> : <p className="aw-ai-empty">暂无模型</p>}
  </section>
}
