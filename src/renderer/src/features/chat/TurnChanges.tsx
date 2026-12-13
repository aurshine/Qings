import type { Comparison, OpenComparison } from '../../workbench/comparison'
import { showError } from '../../utils/toastManager'
import { Button } from '../../components/ui/controls'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { TurnChangeSummary } from '../../../../shared/turn-changes'
const TurnDiffViewer = lazy(() => import('./TurnDiffViewer').then(module => ({ default: module.TurnDiffViewer })))

const changeStatusLabels = { completed: '本轮', stopped: '已停止 · 本轮', failed: '执行失败 · 本轮' }

export function TurnChanges({ rootPath, requestId, themeId, turns, onCompare }: { turns?: Comparison['turns']; onCompare?: OpenComparison; rootPath: string; requestId: string; themeId?: string }) {
  const [summary, setSummary] = useState<TurnChangeSummary | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let disposed = false
    let generation = 0
    setSummary(null); setOpen(false)
    const refresh = async () => {
      const request = ++generation
      try {
        const result = await window.electronAPI.getTurnChangeSummary(requestId, rootPath)
        if (!disposed && request === generation) { setSummary(result) }
      } catch (error) {
        if (!disposed && request === generation) { setSummary(null); showError('读取改动记录失败', error) }
      }
    }
    const unsubscribeEnd = window.electronAPI.onAiChatStreamEnd(event => {
      if (event.requestId === requestId) void refresh()
    })
    const unsubscribeClear = window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef !== rootPath || event.resourceId !== 'turn-change-history') return
      setOpen(false)
      void refresh()
    })
    void refresh()
    return () => { disposed = true; unsubscribeEnd(); unsubscribeClear() }
  }, [rootPath, requestId])
  if (!summary?.files.length) return null
  return <>
    <Button className="mt-2 rounded-sm border px-3 py-2 text-xs" style={{ borderColor: 'var(--aw-border)' }} onClick={() => setOpen(true)}>
      {changeStatusLabels[summary.status]}改动 {summary.files.length} 项 · 查看改动
    </Button>
    {open && <Suspense fallback={<span role="status">正在加载改动对照…</span>}><TurnDiffViewer turns={turns} onCompare={onCompare} rootPath={rootPath} summary={summary} themeId={themeId} onSummaryChange={setSummary} onClose={() => setOpen(false)} /></Suspense>}
  </>
}
