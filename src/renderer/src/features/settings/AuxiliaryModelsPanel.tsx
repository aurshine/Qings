import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import { REASONING_EFFORT_LABELS, type ProviderView } from '../../../../shared/model-catalog'
import { AUXILIARY_TASKS, auxiliaryEffort, type AuxiliaryTask, type AuxiliaryModel } from '../../../../shared/ai-settings'
import { ReasoningSelect } from '../../components/ReasoningSelect'
import { ModelSelect } from '../../components/ModelSelect'
import { Button, IconButton, SegmentedControl } from '../../components/ui/controls'
import { getSelectableProjectModels, modelSelectionKey, useModelCatalog } from '../../modelProviders'
import type { SectionProps } from './AppSettings'

const TASK_LABELS = { title: '会话标题生成', memory: '自主记忆', subagent: '子 Agent 任务' }

export function modelSummary(models: AuxiliaryModel[], providers: ProviderView[]) {
  const first = models[0]
  if (!first) return '主模型'
  const model = providers.find(p => p.id === first.provider)?.models.find(m => m.id === first.model)
  const effort = auxiliaryEffort(first.effort, model?.thinkingLevels ?? [])
  return (model?.name ?? first.model) + (model?.thinkingLevels.length ? ' · ' + REASONING_EFFORT_LABELS[effort] : '')
    + (models.length > 1 ? ' +' + (models.length - 1) : '')
}

export function AuxiliaryModelsPanel({ initialTask, ...props }: SectionProps & { initialTask?: AuxiliaryTask }) {
  const target = useRef<HTMLButtonElement>(null)
  useEffect(() => { target.current?.scrollIntoView({ block: 'center' }) }, [initialTask])
  const [expanded, setExpanded] = useState(initialTask)
  const { settings, onPatch } = props
  const { providers } = useModelCatalog()
  const common = settings.auxiliaryModels ?? []
  const tasks = settings.auxiliaryTasks
  return <>
    <ModelOrder {...props} title="通用调用顺序" models={common} save={auxiliaryModels => onPatch({ auxiliaryModels })} />
    <section className="aw-ai-group">
      <div className="aw-ai-group-heading"><h3>任务配置</h3></div>
      <div className="aw-ai-list">
        {AUXILIARY_TASKS.map(task => {
          const config = tasks?.[task]
          const open = expanded === task
          const update = (independent: boolean, models = config?.models ?? [...common]) =>
            onPatch({ auxiliaryTasks: { ...tasks, [task]: { independent, models } } })
          return <div key={task}>
            <Button ref={task === initialTask ? target : undefined} className="aw-task-heading" aria-expanded={open} onClick={() => setExpanded(open ? undefined : task)}>
              <span>{TASK_LABELS[task]}</span>
              <span className="truncate">{config?.independent ? modelSummary(config.models, providers) : '使用通用配置'}</span>
              {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </Button>
            {open && <div className="aw-task-body">
              <SegmentedControl label={TASK_LABELS[task] + '配置方式'} value={config?.independent ? 'own' : 'common'}
                options={[{ value: 'common', label: '使用通用配置' }, { value: 'own', label: '独立配置' }]}
                onChange={mode => { if ((mode === 'own') !== !!config?.independent) update(mode === 'own') }} />
              {config?.independent && <ModelOrder {...props} title="调用顺序" models={config.models} save={models => update(true, models)} />}
            </div>}
          </div>
        })}
      </div>
    </section>
  </>
}

function ModelOrder({ settings, rootPath, title, models, save }: SectionProps & {
  title: string; models: AuxiliaryModel[]; save: (models: AuxiliaryModel[]) => void
}) {
  const titleId = useId()
  const { providers, loading, error } = useModelCatalog()
  const selected = new Set(models.map(modelSelectionKey))
  const selectable = new Map(getSelectableProjectModels(providers, settings.selectedModels).map(model => [modelSelectionKey(model), model]))
  const addOptions = [...selectable].filter(([key]) => !selected.has(key)).map(([value, model]) => ({
    value, label: model.label, provider: model.providerName, description: model.model,
  }))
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
    <div className="aw-ai-group-heading">
      <h3 id={titleId}>{title}</h3>
      <ModelSelect value="" title="添加辅助模型" placeholder="添加模型" options={addOptions} onChange={add} disabled={!rootPath} compact add />
    </div>
    {models.length > 0 ? <ol className="aw-ai-list aw-auxiliary-model-list" aria-labelledby={titleId}>
      {models.map((ref, index) => {
        const key = modelSelectionKey(ref)
        const provider = providers.find(item => item.id === ref.provider)
        const model = provider?.models.find(item => item.id === ref.model)
        const levels = model?.thinkingLevels ?? []
        const value = auxiliaryEffort(ref.effort, levels)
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
              {levels.length > 0 && <ReasoningSelect compact shortLabel options={['auto', ...levels]} value={value}
                onChange={effort => save(models.map((item, i) => i === index ? { ...ref, effort } : item))} />}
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
