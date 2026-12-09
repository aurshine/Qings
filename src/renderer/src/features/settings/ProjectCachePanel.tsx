import { showError } from '../../utils/toastManager'
import { useState } from 'react'
import { Button } from '../../components/ui/controls'
import ConfirmDialog from '../../components/ConfirmDialog'

export function ProjectCachePanel({ rootPath }: { rootPath: string | null }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const clear = async () => {
    if (!rootPath || busy) return
    setConfirmClear(false)
    setBusy(true)
    setMessage('')
    try {
      const { removed, removedHistories, removedResources } = await window.electronAPI.clearCacheData(rootPath)
      setMessage(removed || removedHistories || removedResources
        ? `已清理 ${removedHistories} 条历史改动、${removed} 个快照和 ${removedResources} 项未声明资源。`
        : '没有可清理的缓存数据。')
    } catch (error) {
      showError('清理缓存数据失败', error)
    } finally { setBusy(false) }
  }
  return <section className="aw-settings-card mt-5" data-testid="project-cache-panel">
    <h3 className="aw-settings-card-title">项目缓存</h3>
    <p className="mt-2 text-sm leading-6 aw-text-muted">清理当前作品的历史 Diff、无用快照和未声明的文件与目录。已声明的资源、聊天记录和恢复稿会保留。</p>
    <Button className="mt-3" variant="secondary" disabled={!rootPath || busy} onClick={() => setConfirmClear(true)}>
      {busy ? '正在清理…' : '清理缓存数据'}
    </Button>
    <p role="status" className="mt-2 text-sm aw-text-muted">{!rootPath ? '请先打开作品。' : busy ? '正在清理项目缓存…' : message}</p>
    <ConfirmDialog visible={confirmClear} title="清理缓存数据？" confirmLabel="清理缓存数据"
      message="将永久删除当前作品中未声明的文件和目录、全部历史 Diff 和无用快照。仍在使用的资源、聊天记录和恢复稿会保留。"
      onConfirm={() => void clear()} onCancel={() => setConfirmClear(false)} />
  </section>
}
