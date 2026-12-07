import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { BrainCircuit, Cable, Check, ChevronDown, Gauge, SlidersHorizontal } from 'lucide-react'
import { GUI_MODEL_APIS, REASONING_EFFORT_LABELS, REASONING_EFFORTS, type ReasoningEffort } from '../../../../shared/model-catalog'
import { getConfiguredThinkingLevels, type ModelConfiguration } from '../../../../shared/model-configuration'
import { Button, Input } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'

export type ModelFormValues = Pick<ModelConfiguration, 'id' | 'api' | 'baseUrl' | 'contextWindow' | 'maxTokens' | 'reasoning' | 'thinkingLevelMap'>

interface ModelConfigurationFormProps {
  initial: ModelConfiguration
  editing: boolean
  inheritApi: boolean
  saving: boolean
  onSave: (values: ModelFormValues) => void
  onCancel: () => void
}

export function ModelConfigurationForm({ initial, editing, inheritApi, saving, onSave, onCancel }: ModelConfigurationFormProps) {
  const connectionHeading = useId()
  const capacityHeading = useId()
  const titleId = useId()
  const [id, setId] = useState(initial.id)
  const [api, setApi] = useState(initial.api ?? '')
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl ?? '')
  const [contextWindow, setContextWindow] = useState(initial.contextWindow?.toString() ?? '')
  const [maxTokens, setMaxTokens] = useState(initial.maxTokens?.toString() ?? '')
  const initialLevels = getConfiguredThinkingLevels(initial.thinkingLevelMap)
  const [enabledLevels, setEnabledLevels] = useState(() => new Set(initialLevels))
  const [requestValues, setRequestValues] = useState(initial.thinkingLevelMap ?? {})
  const modelId = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { modelId.current?.focus() }, [])

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || !id.trim() || !event.currentTarget.reportValidity()) return
    const entries = REASONING_EFFORTS.filter(level => enabledLevels.has(level)).map(level => [level, requestValues[level]?.trim() ?? ''] as const)
    onSave({
      id: id.trim(), api: api || undefined, baseUrl: baseUrl.trim() || undefined,
      contextWindow: contextWindow ? Number(contextWindow) : undefined,
      maxTokens: maxTokens ? Number(maxTokens) : undefined,
      reasoning: undefined,
      thinkingLevelMap: entries.length ? Object.fromEntries(entries) : undefined,
    })
  }

  const toggleLevel = (level: ReasoningEffort, enabled: boolean) => setEnabledLevels(current => {
    const next = new Set(current)
    if (enabled) next.add(level)
    else next.delete(level)
    return next
  })
  const apis = [...new Set(initial.api ? [...GUI_MODEL_APIS, initial.api] : GUI_MODEL_APIS)]
  const apiOptions = [
    ...(inheritApi ? [{ value: '', label: '继承服务商' }] : []),
    ...apis.map(api => ({ value: api, label: api })),
  ]

  return <form className="aw-ai-editor aw-ai-model-editor" aria-labelledby={titleId} onSubmit={submit}>
    <div className="aw-ai-group-heading aw-ai-editor-heading">
      <h4 className="aw-ai-editor-title" id={titleId}>
        <span className="aw-ai-editor-icon"><SlidersHorizontal size={18} aria-hidden="true" /></span>
        {editing ? '配置模型' : '添加模型'}
      </h4>
      <div className="aw-ai-form-actions">
        <Button disabled={saving} onClick={onCancel}>取消</Button>
        <Button type="submit" variant="primary" disabled={saving || !id.trim()}>
          <Check size={15} aria-hidden="true" />{saving ? '保存中…' : '保存模型'}
        </Button>
      </div>
    </div>
    <div className="aw-ai-model-sections">
      <fieldset className="aw-ai-editor-card" aria-labelledby={connectionHeading} disabled={saving}>
        <h5 className="aw-ai-editor-card-heading" id={connectionHeading}>
          <span className="aw-ai-editor-icon"><Cable size={15} aria-hidden="true" /></span>模型连接
        </h5>
        <div className="aw-ai-model-fields aw-ai-connection-fields">
          <label>模型 ID<Input ref={modelId} className="aw-ai-model-code" aria-label="模型 ID" value={id} onChange={event => setId(event.target.value)} /></label>
          <div className="aw-ai-api-field">
            <span>API 类型</span>
            <DropdownSelect compact label="模型 API 类型" value={api} options={apiOptions} disabled={saving} onChange={setApi} />
          </div>
          <label className="aw-ai-field-wide">请求地址<Input className="aw-ai-model-code" aria-label="请求地址" value={baseUrl}
            placeholder="继承服务商" onChange={event => setBaseUrl(event.target.value)} /></label>
        </div>
      </fieldset>
      <fieldset className="aw-ai-editor-card" aria-labelledby={capacityHeading} disabled={saving}>
        <h5 className="aw-ai-editor-card-heading" id={capacityHeading}>
          <span className="aw-ai-editor-icon"><Gauge size={15} aria-hidden="true" /></span>容量限制
        </h5>
        <div className="aw-ai-model-fields aw-ai-capacity-fields">
          <TokenLimitField label="上下文窗口" value={contextWindow} onChange={setContextWindow} />
          <TokenLimitField label="最大输出" value={maxTokens} onChange={setMaxTokens} />
        </div>
      </fieldset>
    </div>
    <details className="aw-ai-editor-card aw-ai-thinking" open={initialLevels.length > 0}>
      <summary>
        <span className="aw-ai-editor-card-heading"><span className="aw-ai-editor-icon"><BrainCircuit size={15} aria-hidden="true" /></span>思考档位</span>
        <ChevronDown className="aw-ai-thinking-chevron" size={16} aria-hidden="true" />
      </summary>
      <fieldset className="aw-ai-thinking-fields" aria-label="思考档位" disabled={saving}>
        <table className="aw-ai-thinking-table">
          <thead><tr><th scope="col">档位</th><th scope="col">请求值</th><th scope="col">可用</th></tr></thead>
          <tbody>{REASONING_EFFORTS.map(level => {
            const label = REASONING_EFFORT_LABELS[level]
            const enabled = enabledLevels.has(level)
            return <tr key={level}>
              <th scope="row">{label}</th>
              <td><Input className="aw-ai-model-code" aria-label={`${label} 请求值`} placeholder={enabled ? level : ''}
                value={enabled ? requestValues[level] ?? '' : ''} disabled={!enabled}
                onChange={event => setRequestValues({ ...requestValues, [level]: event.target.value })} /></td>
              <td>
                <label className="aw-ai-thinking-toggle">
                  <input type="checkbox" role="switch" aria-label={`${label} 可用`} checked={enabled}
                    onChange={event => toggleLevel(level, event.target.checked)} />
                  <span aria-hidden="true" />
                </label>
              </td>
            </tr>
          })}</tbody>
        </table>
      </fieldset>
    </details>
  </form>
}

function TokenLimitField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const unitId = useId()
  return <label>{label}<span className="aw-ai-token-field">
    <Input className="aw-ai-model-code" aria-label={label} aria-describedby={unitId} type="number" min={1} max={Number.MAX_SAFE_INTEGER} step={1}
      placeholder="默认" value={value} onChange={event => onChange(event.target.value)} />
    <span className="aw-ai-token-unit" id={unitId}>tokens</span>
  </span></label>
}
