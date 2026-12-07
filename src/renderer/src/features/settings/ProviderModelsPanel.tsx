import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Check, Plus, Search, Trash2 } from 'lucide-react'
import { GUI_MODEL_APIS, type ProviderView } from '../../../../shared/model-catalog'
import type { ModelConfiguration, ProviderConfiguration } from '../../../../shared/model-configuration'
import { withModelReasoningSetting } from '../../../../shared/ai-settings'
import { Button, IconButton, Input } from '../../components/ui/controls'
import { showError } from '../../utils/toastManager'
import type { SectionProps } from './AppSettings'
import { ModelConfigurationForm, type ModelFormValues } from './ModelConfigurationForm'

interface ProviderModelsPanelProps extends Omit<SectionProps, 'rootPath'> {
  rootPath: string
  provider: ProviderView
  canEdit: boolean
  mutate: (change: (config: ProviderConfiguration) => ProviderConfiguration | null) => Promise<boolean>
}

interface ModelEditor { sourceId?: string; initial: ModelConfiguration | null }

export function ProviderModelsPanel({ rootPath, settings, onPatch, provider, canEdit, mutate }: Readonly<ProviderModelsPanelProps>) {
  const [editor, setEditor] = useState<ModelEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const editRevision = useRef(0)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const loadingHeading = useRef<HTMLHeadingElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => () => { editRevision.current++ }, [])
  useLayoutEffect(() => {
    if (editor && !editor.initial) loadingHeading.current?.focus()
    if (!editor && returnFocus.current) {
      const previous = returnFocus.current
      returnFocus.current = null
      if (previous.isConnected) previous.focus()
      else addButton.current?.focus()
    }
  }, [editor])

  const selected = settings.selectedModels?.[provider.id] ?? provider.selectedModels ?? []
  const inheritApi = !!provider.api || !provider.isCustom || provider.models.some(model => !model.isCustom)
  const term = query.trim().toLocaleLowerCase()
  const models = provider.models.filter(model => !term || model.name.toLocaleLowerCase().includes(term) || model.id.toLocaleLowerCase().includes(term))

  const closeEditor = () => { editRevision.current++; setEditor(null) }
  const add = (event: MouseEvent<HTMLButtonElement>) => {
    returnFocus.current = event.currentTarget
    setEditor({ initial: { id: '', ...(inheritApi ? {} : { api: provider.models[0]?.api ?? GUI_MODEL_APIS[0] }) } })
  }
  const edit = async (id: string, trigger: HTMLButtonElement) => {
    returnFocus.current = trigger
    const revision = ++editRevision.current
    setEditor({ sourceId: id, initial: null })
    try {
      const config = await window.electronAPI.getModelConfig(rootPath, provider.id)
      if (revision !== editRevision.current) return
      const initial = config?.models?.find(item => item.id === id)
      if (!initial) throw new Error('模型配置已移除')
      setEditor({ sourceId: id, initial })
    } catch (error) {
      if (revision !== editRevision.current) return
      closeEditor()
      showError('读取模型配置失败', error)
    }
  }

  const save = async (values: ModelFormValues) => {
    if (!editor?.initial || saving) return
    setSaving(true)
    try {
      if (await mutate(config => {
        const models = config.models ?? []
        const source = models.find(model => model.id === editor.sourceId)
        if (editor.sourceId && !source) throw new Error('模型配置已移除')
        const target = models.findIndex(model => model.id === values.id)
        if (target !== -1 && editor.sourceId !== values.id) throw new Error('模型 ID 已存在')
        const model: ModelConfiguration = { ...source, ...values }
        for (const [key, value] of Object.entries(values)) if (value === undefined) delete model[key]
        return { ...config, models: target < 0 ? [...models, model] : models.map((item, index) => index === target ? model : item) }
      })) {
        onPatch({ defaultModel: values.id, defaultProvider: provider.id })
        closeEditor()
      }
    } finally { setSaving(false) }
  }

  const remove = async (id: string) => {
    setSaving(true)
    try {
      if (!await mutate(({ models = [], ...config }) => {
        const remaining = models.filter(model => model.id !== id)
        return remaining.length || Object.keys(config).length ? { ...config, models: remaining } : null
      })) return
      const wasDefault = settings.defaultProvider === provider.id && settings.defaultModel === id
      onPatch({
        ...(wasDefault ? { defaultModel: provider.models.find(model => model.id !== id)?.id ?? '' } : {}),
        selectedModels: { ...settings.selectedModels, [provider.id]: selected.filter(model => model !== id) },
        modelThinkingLevels: withModelReasoningSetting(settings, provider.id, id, 'auto'),
      })
    } finally { setSaving(false) }
  }

  return <div onKeyDown={event => {
    if (!editor || event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.defaultPrevented) return
    event.preventDefault(); event.stopPropagation()
    if (!saving) closeEditor()
  }}>
    <div hidden={!!editor}>
      <div className="aw-ai-model-toolbar">
        {provider.models.length > 0 && <label className="aw-search-field aw-ai-model-search">
          <Search size={15} aria-hidden="true" />
          <Input type="search" aria-label="搜索模型" placeholder="搜索模型" value={query} onChange={event => setQuery(event.target.value)} />
        </label>}
        {canEdit && <Button ref={addButton} variant="secondary" disabled={saving} onClick={add}><Plus size={15} aria-hidden="true" />添加模型</Button>}
      </div>
      {models.length ? <div className="aw-ai-list aw-ai-model-list" role="region" aria-label="模型列表" tabIndex={0}>
        {models.map(model => {
          const checked = selected.includes(model.id)
          return <div className="aw-ai-model-card" key={model.id}>
            <Button role="checkbox" aria-checked={checked} disabled={!provider.configured || saving} className="aw-ai-model-check" onClick={() => onPatch({
              selectedModels: { ...settings.selectedModels, [provider.id]: checked ? selected.filter(id => id !== model.id) : [...selected, model.id] },
            })}>
              <span className="aw-ai-checkbox" aria-hidden="true">{checked && <Check size={12} strokeWidth={3} />}</span>
              <span className="truncate">{model.name}</span>
            </Button>
            {canEdit && model.isCustom && <div className="aw-ai-row-actions">
              <Button variant="secondary" aria-label={`配置 ${model.id}`} disabled={saving} onClick={event => { void edit(model.id, event.currentTarget) }}>配置</Button>
              <IconButton className="hover:text-danger" label={`移除 ${model.id}`} disabled={saving} onClick={() => { void remove(model.id) }}><Trash2 size={14} aria-hidden="true" /></IconButton>
            </div>}
          </div>
        })}
      </div> : <p className="aw-ai-empty" role="status">{term && provider.models.length ? '未找到匹配的模型' : '暂无模型'}</p>}
    </div>
    {editor && (editor.initial ? <ModelConfigurationForm initial={editor.initial} editing={editor.sourceId !== undefined}
      inheritApi={inheritApi || editor.initial.api === undefined} saving={saving}
      onSave={values => { void save(values) }} onCancel={closeEditor} /> : <div className="aw-ai-group-heading aw-ai-editor-heading">
      <h4 ref={loadingHeading} tabIndex={-1}>正在读取模型配置…</h4><Button variant="secondary" onClick={closeEditor}>取消</Button>
    </div>)}
  </div>
}
