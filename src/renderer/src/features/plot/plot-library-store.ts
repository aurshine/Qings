import { useEffect, useSyncExternalStore } from 'react'
import type { PlotSketchLibrary, PlotCommitReply, PlotSketchDelta } from '../../../../shared/app-contracts'
import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import { applyPlotDelta } from '../../../../shared/plot-library'
import { showError } from '../../utils/toastManager'
import { registerProjectCacheReleaser } from '../../hooks/project-release-registry'

interface PlotLibraryState {
  plot: ProjectResourceSnapshot<PlotSketchLibrary> | null
  loading: Promise<ProjectResourceSnapshot<PlotSketchLibrary>> | null
  generation: number
  listeners: Set<() => void>
}
const libraries = new Map<string, PlotLibraryState>()

registerProjectCacheReleaser(async (root, stillInactive) => {
  const state = libraries.get(root)
  if (!state) return
  if (state.listeners.size) throw new Error('剧情草图仍在使用，暂不能释放')
  await state.loading?.catch(() => {})
  if (!stillInactive()) return
  if (state.listeners.size) throw new Error('剧情草图仍在使用，暂不能释放')
  state.generation++
  if (libraries.get(root) === state) libraries.delete(root)
})

function entry(root: string): PlotLibraryState {
  let state = libraries.get(root)
  if (!state) {
    state = { plot: null, loading: null, generation: 0, listeners: new Set() }
    libraries.set(root, state)
  }
  return state
}

function publish(state: PlotLibraryState) { for (const listener of state.listeners) listener() }
function loadPlotLibrary(root: string, refresh = false): Promise<ProjectResourceSnapshot<PlotSketchLibrary>> {
  const state = entry(root)
  if (state.loading) return state.loading
  if (!refresh && state.plot) return Promise.resolve(state.plot)
  const generation = state.generation
  const request = window.electronAPI.plotSketchList(root).then(snapshot => {
    if (snapshot.projectRef !== root || snapshot.resourceId !== 'plot-library') throw new Error('草图列表响应身份不匹配')
    if (generation === state.generation && (!state.plot || snapshot.revision >= state.plot.revision)) { state.plot = snapshot; publish(state) }
    return state.plot ?? snapshot
  }).finally(() => { if (state.loading === request) state.loading = null })
  state.loading = request
  return request
}
async function refreshPlotLibrary(root: string, revision?: number): Promise<ProjectResourceSnapshot<PlotSketchLibrary>> {
  if (revision !== undefined && (entry(root).plot?.revision ?? -1) >= revision) return entry(root).plot!
  let snapshot = await loadPlotLibrary(root, true)
  // An event may arrive during an older read. Share that read, then catch up to the event.
  while (revision !== undefined && snapshot.revision < revision) snapshot = await loadPlotLibrary(root, true)
  return snapshot
}
function acceptPlotDelta(delta: ProjectResourceSnapshot<PlotSketchDelta>): void {
  const state = entry(delta.projectRef)
  if (delta.resourceId !== 'plot-library' || delta.revision < (state.plot?.revision ?? -1)) return
  if (!('sketches' in delta) && state.loading) {
    // Preserve other changes from a full read already in progress before applying an order-only update.
    const apply = () => { if (libraries.get(delta.projectRef) === state) acceptPlotDelta(delta) }
    void state.loading.then(apply, apply)
    return
  }
  if (!state.plot) return
  const next = { ...applyPlotDelta(state.plot, delta), projectRef: delta.projectRef, resourceId: 'plot-library', revision: delta.revision }
  if (JSON.stringify(next) === JSON.stringify(state.plot)) return
  state.generation++
  state.plot = next
  publish(state)
}
export function acceptPlotCommit(reply: PlotCommitReply, root: string): Extract<PlotCommitReply, { success: true }> {
  if (!reply.success) throw Object.assign(new Error(reply.message), { commit: reply })
  if (reply.delta.projectRef !== root || reply.delta.resourceId !== 'plot-library') throw new Error('草图提交响应身份不匹配')
  acceptPlotDelta(reply.delta)
  return reply
}
export function usePlotLibrary(root: string | null, loadPlot: boolean) {
  const state = root ? entry(root) : null
  const plot = useSyncExternalStore(listener => {
    state?.listeners.add(listener)
    return () => { state?.listeners.delete(listener) }
  }, () => state?.plot ?? null)
  useEffect(() => {
    if (!root) return
    let active = true
    const refresh = (revision?: number) => void refreshPlotLibrary(root, revision).catch(error => { if (active) showError('刷新剧情草图列表失败', error) })
    const loaded = () => loadPlot || !!entry(root).plot || !!entry(root).loading
    const focus = () => { if (loaded()) refresh() }
    if (loadPlot) void loadPlotLibrary(root).catch(error => { if (active) showError('读取剧情草图列表失败', error) })
    const dispose = window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef !== root || event.scope !== 'plot' || !loaded()) return
      const state = entry(root)
      if (event.plotOrder && (state.plot || state.loading)) {
        acceptPlotDelta({ ...event.plotOrder, projectRef: root, resourceId: 'plot-library', revision: event.revision })
      } else refresh(event.revision)
    })
    window.addEventListener('focus', focus)
    return () => { active = false; dispose(); window.removeEventListener('focus', focus) }
  }, [root, loadPlot])
  return plot
}
