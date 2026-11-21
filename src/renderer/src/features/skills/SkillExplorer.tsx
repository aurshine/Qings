import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import { Button, IconButton } from '../../components/ui/controls'
import React, { useState } from 'react'
import { BookOpen, Plus, RefreshCw } from 'lucide-react'
import type { ManagedSkillDetail, SkillManagerPayload } from '../../global'
import { showToast } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import { flushEditorSaves } from '../../hooks/useRecoverableSave'

export const SkillExplorer: React.FC<{
  rootPath: string | null
  payload: ProjectResourceSnapshot<SkillManagerPayload> | null
  loading: boolean
  selectedName: string | null
  onSelect: (skill: ManagedSkillDetail) => void
  onCreate: () => void
  onRefresh: () => Promise<void>
}> = ({ rootPath, payload, loading, selectedName, onSelect, onCreate, onRefresh }) => {
  payload = payload?.projectRef === rootPath && payload.resourceId === 'skills' ? payload : null
  const [saving, setSaving] = useState<string | null>(null)
  const [confirmRefresh, setConfirmRefresh] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const refresh = async () => {
    if (!rootPath || refreshing) return
    setConfirmRefresh(false)
    setRefreshing(true)
    try {
      await flushEditorSaves()
      await window.electronAPI.updateBundledSkills(rootPath)
      showToast('info', '应用 Skill 已更新')
    } catch (error) {
      showToast('error', `更新应用 Skill 失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setRefreshing(false)
    }
  }

  const toggle = async (skill: ManagedSkillDetail) => {
    try {
      setSaving(skill.name)
      await window.electronAPI.setManagedSkillEnabled(skill.name, !skill.enabled, rootPath!)
      await onRefresh()
    } catch (error) { showToast('error', error instanceof Error ? error.message : String(error)) } finally { setSaving(null) }
  }
  return <div className="flex h-full flex-col">
    <header className="aw-explorer-header">
      <div className="aw-explorer-heading">
        <h2>Skills</h2>
        <span className="aw-explorer-count">{payload?.skills.length ?? 0}</span>
      </div>
      <div className="flex items-center gap-1">
        <IconButton label="刷新" className="explorer-icon-button" disabled={!rootPath || loading || refreshing || saving !== null} onClick={() => setConfirmRefresh(true)}><RefreshCw size={14} className={loading || refreshing ? 'animate-spin' : ''} /></IconButton>
        <IconButton label="创建 Skill" className="explorer-icon-button" disabled={!rootPath} onClick={onCreate}><Plus size={15} /></IconButton>
      </div>
    </header>
    <div className="flex-1 space-y-4 overflow-y-auto p-2.5">{Boolean(payload?.diagnostics?.length) && <div role="alert" className="rounded-[var(--aw-radius-control)] border p-3 text-xs text-warning">部分 Skill 未能加载。{payload?.diagnostics?.map((item, index) => <div key={`${item.path}-${index}`} className="mt-2 break-words">{item.path}<br />{item.message}</div>)}</div>}<div className="space-y-1">{payload?.skills.map(skill => <div key={skill.name} className="aw-skill-row" data-selected={selectedName === skill.name}>
        <Button onClick={() => onSelect(skill)} className="aw-list-item">
          <div className="flex items-center gap-2 pr-8"><BookOpen size={14} /><span className="min-w-0 flex-1 truncate text-sm font-medium">{skill.name}</span></div>
          <div className="mt-2 line-clamp-2 text-xs leading-5 aw-text-muted">{skill.description}</div>
          <div className="mt-2 text-xs aw-text-muted">{saving === skill.name ? '保存中…' : `${skill.enabled ? '已启用' : '已停用'}`}</div>
        </Button>
        <Button className="aw-skill-toggle" role="switch" aria-checked={skill.enabled} aria-label={`启用 ${skill.name}`} disabled={!skill.valid || saving === skill.name || refreshing} onClick={() => void toggle(skill)}><span className="aw-skill-toggle-track" aria-hidden="true"><span /></span></Button>
      </div>)}</div>
    </div>
    <ConfirmDialog
      visible={confirmRefresh}
      title="更新应用 Skill"
      message="重新加载并更新内置 Skill"
      confirmLabel="确认更新"
      onConfirm={() => void refresh()}
      onCancel={() => setConfirmRefresh(false)}
    />
  </div>
}
