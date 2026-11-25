import { showError } from '../../utils/toastManager'
import { useEffect, useState } from 'react'
import type { PlotSketch, PlotSketchSummary } from '../../../../shared/app-contracts'
import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import { registerProjectCacheReleaser } from '../../hooks/project-release-registry'
import { sha256Hex } from '../../utils/sha256'

export async function plotDigest(value: unknown): Promise<string> {
  if (value && typeof value === 'object' && 'digest' in value) return String(value.digest)
  return sha256Hex(JSON.stringify(value))
}

const details = new Map<string, ProjectResourceSnapshot<PlotSketch>>()
const pending = new Map<string, Promise<ProjectResourceSnapshot<PlotSketch>>>()
registerProjectCacheReleaser(async (root, stillInactive) => {
  const belongsToRoot = (key: string) => {
    try { return JSON.parse(key)[0] === root } catch { return false }
  }
  await Promise.allSettled([...pending].filter(([key]) => belongsToRoot(key)).map(([, request]) => request))
  if (!stillInactive()) return
  for (const key of details.keys()) if (belongsToRoot(key)) details.delete(key)
  for (const key of pending.keys()) if (belongsToRoot(key)) pending.delete(key)
})
export function loadPlotSketch(root: string, id: string, summary?: PlotSketchSummary): Promise<ProjectResourceSnapshot<PlotSketch>> {
  const key = JSON.stringify([root, id, summary?.contentRevision])
  const cached = details.get(key)
  if (summary && cached) return Promise.resolve({ ...cached, ...summary })
  const existing = pending.get(key)
  if (existing) return existing
  const request = window.electronAPI.plotSketchRead(root, id).then(snapshot => {
    if (snapshot.projectRef !== root || snapshot.resourceId !== id || snapshot.id !== id) throw new Error('草图详情响应身份不匹配')
    details.set(JSON.stringify([root, id, snapshot.contentRevision]), snapshot)
    while (details.size > 12) details.delete(details.keys().next().value!)
    return snapshot
  }).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
export function usePlotSketch(root: string, summary: PlotSketchSummary | undefined, enabled = true, keepPrevious = false) {
  const [detail, setDetail] = useState<ProjectResourceSnapshot<PlotSketch> | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setFailed(false)
    if (enabled && root && summary) void loadPlotSketch(root, summary.id, summary).then(result => {
      if (active) setDetail(result)
    }).catch(reason => { if (active) { setFailed(true); showError('读取剧情草图失败', reason) } })
    return () => { active = false }
  }, [root, summary?.id, summary?.digest, summary?.contentRevision, enabled])
  return { detail: detail?.projectRef === root && (detail.id === summary?.id || keepPrevious) ? detail : null, failed }
}
export function usePlotSearch(root: string, query: string, revision: number | undefined, enabled = true) {
  const [result, setResult] = useState<{ root: string; query: string; revision: number | undefined; ids: Set<string> } | null>(null)
  useEffect(() => {
    let active = true
    if (!enabled || !root || !query.trim()) return
    const timer = setTimeout(() => {
      void window.electronAPI.plotSketchSearch(root, { query }).then(snapshot => {
        if (active && snapshot.projectRef === root && snapshot.resourceId === 'plot-library') setResult({ root, query, revision, ids: new Set(snapshot.ids) })
      }).catch(reason => { if (active) { showError('搜索剧情草图失败', reason) } })
    }, 180)
    return () => { active = false; clearTimeout(timer) }
  }, [root, query, revision, enabled])
  return { ids: result?.root === root && result.query === query && result.revision === revision ? result.ids : null }
}
