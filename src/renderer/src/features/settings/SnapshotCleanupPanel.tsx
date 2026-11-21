import { useState } from 'react'
import { Button } from '../../components/ui/controls'
import ConfirmDialog from '../../components/ConfirmDialog'

export function SnapshotCleanupPanel({ rootPath }: { rootPath: string | null }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const clear = async () => {
    if (!rootPath || busy) return
    setConfirmClear(false)
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const { removed, removedHistories } = await window.electronAPI.clearCacheData(rootPath)
      setMessage(removed || removedHistories ? `已清理 ${removedHistories} 条历史改动和 ${removed} 个快照。` : '没有可清理的缓存数据。')
    } catch (error) {
      setError(`清理未完成：${error instanceof Error ? error.message : String(error)}`)
    } finally { setBusy(false) }
  }
  return <section className="aw-settings-card mt-5" data-testid="snapshot-cleanup-panel">
    <h3 className="aw-settings-card-title">项目缓存</h3>
    <p className="mt-2 text-sm leading-6 aw-text-muted">清理当前作品的历史 Diff 和无用快照，保留正文、聊天记录和恢复稿。</p>
    <Button className="mt-3" variant="secondary" disabled={!rootPath || busy} onClick={() => setConfirmClear(true)}>
      {busy ? '正在清理…' : '清理缓存数据'}
    </Button>
    <p role="status" className="mt-2 text-sm aw-text-muted">{!rootPath ? '请先打开作品。' : busy ? '正在检查快照引用，大型作品可能需要几秒。' : message}</p>
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    <ConfirmDialog visible={confirmClear} title="清理缓存数据？" confirmLabel="清理缓存数据"
      message="将永久删除当前作品的全部历史 Diff，并清理不再使用的快照。正文、聊天记录和恢复稿会保留。清理后无法查看以前的 AI 改动。"
      onConfirm={() => void clear()} onCancel={() => setConfirmClear(false)} />
  </section>
}
