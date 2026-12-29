import { useId } from 'react'
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import type { ProjectModelRef } from '../../../../shared/model-catalog'
import { ModelSelect } from '../../components/ModelSelect'
import { IconButton, SettingsSwitch } from '../../components/ui/controls'
import { getSelectableProjectModels, modelSelectionKey, useModelCatalog } from '../../modelProviders'
import type { SectionProps } from './AppSettings'

export function AuxiliaryModelsPanel({ settings, onPatch, rootPath }: SectionProps) {
  const titleId = useId()
  const { providers, loading, error } = useModelCatalog()
  const models = settings.auxiliaryModels ?? []
  const selected = new Set(models.map(modelSelectionKey))
  const selectable = new Map(getSelectableProjectModels(providers, settings.selectedModels).map(model => [modelSelectionKey(model), model]))
  const addOptions = [...selectable].filter(([key]) => !selected.has(key)).map(([value, model]) => ({
    value, label: model.label, provider: model.providerName, description: model.model,
  }))
  const save = (auxiliaryModels: ProjectModelRef[]) => onPatch({ auxiliaryModels })
  const add = (key: string) => {
    const option = selectable.get(key)
    if (option && !selected.has(key)) save([...models, { provider: option.provider, model: option.model }])
  }
  const move = (index: number, offset: number) => {
    const next = [...models]
    const target = index + offset
    next[index] = models[target]
    next[target] = models[index]
    save(next)
  }

  return <section className="aw-ai-group" aria-labelledby={titleId}>
    <SettingsSwitch label="后台学习轻小说创作偏好" disabled={!rootPath} checked={settings.backgroundMemory === true}
      onChange={backgroundMemory => onPatch({ backgroundMemory })} />
    <div className="aw-ai-group-heading">
      <h3 id={titleId}>调用顺序</h3>
      <ModelSelect value="" title="添加辅助模型" placeholder="添加模型" options={addOptions} onChange={add} disabled={!rootPath} compact add />
    </div>
    {models.length > 0 ? <ol className="aw-ai-list aw-auxiliary-model-list" aria-labelledby={titleId}>
      {models.map((ref, index) => {
        const key = modelSelectionKey(ref)
        const provider = providers.find(item => item.id === ref.provider)
        const model = provider?.models.find(item => item.id === ref.model)
        const name = model?.name ?? ref.model
        const providerName = provider?.name ?? ref.provider
        const actionLabel = `${providerName} ${name}`
        return <li key={key}>
          <div className="aw-auxiliary-model-row">
            <div className="aw-auxiliary-model-name">
              <span className="truncate font-medium">{name}</span>
              <span className="aw-ai-provider-tag truncate">{providerName}{!loading && !error && !selectable.has(key) && ' · 不可选'}</span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <IconButton label={`上移 ${actionLabel}`} disabled={index === 0} onClick={() => move(index, -1)}><ChevronUp size={15} /></IconButton>
              <IconButton label={`下移 ${actionLabel}`} disabled={index === models.length - 1} onClick={() => move(index, 1)}><ChevronDown size={15} /></IconButton>
              <IconButton label={`移除 ${actionLabel}`} className="hover:text-danger" onClick={() => save(models.filter((_, position) => position !== index))}><Trash2 size={14} /></IconButton>
            </div>
          </div>
        </li>
      })}
    </ol> : <p className="aw-ai-empty">暂无辅助模型</p>}
  </section>
}
