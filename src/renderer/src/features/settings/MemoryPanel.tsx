import { useEffect, useState } from 'react'
import { ChevronRight, LoaderCircle } from 'lucide-react'
import {
  auxiliaryList, DEFAULT_MEMORY_SCHEDULE, MEMORY_MAX, type MemoryLimits, type MemorySchedule, type MemoryStatus,
} from '../../../../shared/ai-settings'
import { Button, Input, SettingsSwitch } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { useModelCatalog } from '../../modelProviders'
import { showError } from '../../utils/toastManager'
import { modelSummary } from './AuxiliaryModelsPanel'
import type { SectionProps } from './AppSettings'

const frequencies = [
  { value: 'low', label: '低频' }, { value: 'standard', label: '标准' },
  { value: 'high', label: '高频' }, { value: 'custom', label: '自定义' },
]
const fields = [
  ['minutes', '空闲等待时间', '分钟'], ['turns', '累积对话轮数', '轮'], ['characters', '累积文本量', '字符'],
] as const

export function MemoryPanel({ settings, onPatch, rootPath, onModels }: SectionProps & { onModels: () => void }) {
  const { providers } = useModelCatalog()
  const schedule = settings.memorySchedule ?? DEFAULT_MEMORY_SCHEDULE
  const update = (patch: Partial<MemorySchedule>) => onPatch({ memorySchedule: { ...schedule, ...patch } })
  const enabled = !!settings.backgroundMemory
  return <div className="aw-ai-auxiliary-page">
    <SettingsSwitch label="启用自主记忆" checked={enabled} onChange={backgroundMemory => onPatch({ backgroundMemory })} />
    <section className="aw-ai-group">
      <div className="aw-ai-group-heading"><h3>学习设置</h3></div>
      <div className="aw-ai-list aw-memory-settings">
        <div className="aw-memory-row">
          学习频率
          <DropdownSelect compact label="学习频率" options={frequencies} value={schedule.frequency}
            onChange={frequency => update({ frequency: frequency as MemorySchedule['frequency'] })} />
        </div>
        {schedule.frequency === 'custom' && <CustomLimits limits={schedule.custom} save={custom => update({ custom })} />}
        <SettingsSwitch label="切换会话后首次对话时学习" checked={schedule.onSessionChange}
          onChange={onSessionChange => update({ onSessionChange })} />
        <Button className="aw-task-heading" onClick={onModels}>
          <span>学习模型</span><span className="truncate">{modelSummary(auxiliaryList(settings, 'memory'), providers)}</span>
          <ChevronRight size={15} />
        </Button>
      </div>
    </section>
    {rootPath && <MemoryActivity root={rootPath} enabled={enabled} />}
  </div>
}

function CustomLimits({ limits, save }: { limits: MemoryLimits; save: (limits: MemoryLimits) => void }) {
  return fields.map(([key, label, unit]) => <label className="aw-memory-row" key={key}>
    {label}
    <span className="flex items-center gap-2">
      <Input key={limits[key]} aria-label={label} type="number" required min={1} max={MEMORY_MAX[key]} defaultValue={limits[key]}
        onKeyDown={event => {
          if (event.key === 'Escape') event.currentTarget.value = String(limits[key])
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
        }}
        onBlur={({ currentTarget: input }) => {
          if (!input.validity.valid) {
            input.value = String(limits[key])
            showError(label + '需为 1 至 ' + MEMORY_MAX[key] + ' 的整数')
          } else if (input.valueAsNumber !== limits[key]) save({ ...limits, [key]: input.valueAsNumber })
        }} />
      {unit}
    </span>
  </label>)
}

function MemoryActivity({ root, enabled }: { root: string; enabled: boolean }) {
  const [status, setStatus] = useState<MemoryStatus>()
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || starting) return
    let active = true
    let timer: number
    const refresh = async () => {
      try {
        const result = await window.electronAPI.getMemoryStatus(root)
        if (active) { setStatus(result); setFailed(false) }
      } catch {
        if (active) setFailed(true)
      }
      if (active) timer = window.setTimeout(refresh, 1500)
    }
    void refresh()
    return () => { active = false; window.clearTimeout(timer) }
  }, [root, enabled, starting])
  const learn = async () => {
    setStarting(true)
    try { setStatus(await window.electronAPI.learnNow(root)) }
    catch (error) { showError('启动学习失败', error) }
    finally { setStarting(false) }
  }
  const busy = starting || status?.running
  const label = !enabled ? '已关闭' : failed ? '读取状态失败' : !status ? '正在读取…' : busy ? '学习中'
    : status.pending ? '等待学习' : status.error ? '学习失败' : '空闲'
  return <section className="aw-ai-group">
    <div className="aw-ai-group-heading"><h3>运行状态</h3></div>
    <div className="aw-ai-list">
      <div className="aw-memory-row">
        <span role="status" className="flex items-center gap-2">
          {enabled && busy && <LoaderCircle size={15} className="animate-spin" />}{label}
        </span>
        <Button variant="secondary" disabled={!enabled || failed || busy || !status?.pending} onClick={learn}>立即学习</Button>
      </div>
      {enabled && status && !failed && <>
        {status.error && !busy && <div className="aw-memory-row text-danger">{status.error}</div>}
        <dl className="aw-memory-stats">
          <div><dt>待学习对话</dt><dd>{status.pending} 轮</dd></div>
          <div><dt>上次学习</dt><dd>{status.lastLearned ? new Date(status.lastLearned).toLocaleString('zh-CN',
            { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '暂无'}</dd></div>
          <div><dt>今日学习</dt><dd>{status.today} 次</dd></div>
        </dl>
      </>}
    </div>
  </section>
}
