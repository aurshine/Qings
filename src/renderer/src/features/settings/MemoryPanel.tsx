import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { auxiliaryList, DEFAULT_MEMORY_SCHEDULE, type MemorySchedule } from '../../../../shared/ai-settings'
import { Button, SettingsSwitch } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { useModelCatalog } from '../../modelProviders'
import { showError, showToast } from '../../utils/toastManager'
import { modelSummary } from './AuxiliaryModelsPanel'
import type { SectionProps } from './AppSettings'

const frequencies = [
  { value: 'low', label: '低频' }, { value: 'standard', label: '标准' },
  { value: 'high', label: '高频' },
]

export function MemoryPanel({ settings, onPatch, rootPath, onModels }: SectionProps & { onModels: () => void }) {
  const { providers } = useModelCatalog()
  const schedule = settings.memorySchedule ?? DEFAULT_MEMORY_SCHEDULE
  const [starting, setStarting] = useState(false)
  const enabled = !!settings.backgroundMemory
  const learn = async () => {
    if (!rootPath) return
    setStarting(true)
    try {
      const result = await window.electronAPI.learnNow(rootPath)
      showToast('info', result === 'started' ? '已开始学习' : result === 'busy' ? '正在学习中' : '暂无待学习的对话')
    } catch (error) { showError('启动学习失败', error) }
    finally { setStarting(false) }
  }
  return <div className="aw-ai-auxiliary-page">
    <SettingsSwitch label="启用自主记忆" checked={enabled} onChange={backgroundMemory => onPatch({ backgroundMemory })} />
    <section className="aw-ai-group">
      <div className="aw-ai-group-heading"><h3>学习设置</h3></div>
      <div className="aw-ai-list aw-memory-settings">
        <div className="aw-memory-row">
          学习频率
          <DropdownSelect compact label="学习频率" options={frequencies} value={schedule.frequency}
            onChange={frequency => onPatch({ memorySchedule: { frequency: frequency as MemorySchedule['frequency'] } })} />
        </div>
        <Button className="aw-task-heading" onClick={onModels}>
          <span>学习模型</span><span className="truncate">{modelSummary(auxiliaryList(settings, 'memory'), providers)}</span>
          <ChevronRight size={15} />
        </Button>
      </div>
    </section>
    <Button variant="secondary" disabled={!rootPath || !enabled || starting} onClick={learn}>立即学习</Button>
  </div>
}
