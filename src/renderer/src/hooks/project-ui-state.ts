import { mergeProjectUIState, type PersistedEditorViewState, type ProjectUIState } from '../../../shared/project-ui-state'
import { showToast } from '../utils/toastManager'

interface ProjectState {
  value?: ProjectUIState
  loading?: Promise<ProjectUIState>
  pending: ProjectUIState
  pendingViews: Map<string, PersistedEditorViewState | null>
  saving?: Promise<void>
  timer?: ReturnType<typeof setTimeout>
  listeners: Set<() => void>
}
const projects = new Map<string, ProjectState>()
function entry(root: string): ProjectState {
  let state = projects.get(root)
  if (!state) {
    state = { pending: {}, pendingViews: new Map(), listeners: new Set() }
    projects.set(root, state)
  }
  return state
}
function publish(state: ProjectState) { state.listeners.forEach(listener => listener()) }
function mergeEditorViews(value: ProjectUIState, pending: Map<string, PersistedEditorViewState | null>): ProjectUIState {
  if (!pending.size) return value
  const editorViewStates = { ...value.editorViewStates }
  for (const [path, viewState] of pending) {
    if (viewState === null) delete editorViewStates[path]
    else editorViewStates[path] = viewState
  }
  return { ...value, editorViewStates }
}

export function loadProjectUIState(root: string): Promise<ProjectUIState> {
  const state = entry(root)
  if (state.value) return Promise.resolve(state.value)
  if (!state.loading) {
    state.loading = window.electronAPI.getProjectUIState(root).then(value => {
      state.value = mergeEditorViews(mergeProjectUIState(value, state.pending), state.pendingViews)
      publish(state)
      return state.value
    }).finally(() => { state.loading = undefined })
  }
  return state.loading
}
export function projectUIStateSnapshot(root: string): ProjectUIState | undefined { return entry(root).value }
export function subscribeProjectUIState(root: string, listener: () => void): () => void {
  const state = entry(root)
  state.listeners.add(listener)
  return () => { state.listeners.delete(listener) }
}

/** Update the shared working value immediately; coalesce writes for at most 300 ms. */
export function queueProjectUIState(root: string, patch: ProjectUIState): void {
  const state = entry(root)
  state.pending = mergeProjectUIState(state.pending, patch)
  if (state.value) state.value = mergeProjectUIState(state.value, patch)
  publish(state)
  if (!state.timer) state.timer = setTimeout(() => {
    state.timer = undefined
    void flushProjectUIState(root).catch(error => showToast('error', `保存项目界面设置失败：${String(error)}`))
  }, 300)
}

/** Update one view by VFS address and coalesce disk writes with other UI state. */
export function queueProjectEditorViewState(root: string, path: string, viewState: PersistedEditorViewState | null): void {
  const state = entry(root)
  state.pendingViews.set(path, viewState)
  if (state.value) state.value = mergeEditorViews(state.value, new Map([[path, viewState]]))
  publish(state)
  if (!state.timer) state.timer = setTimeout(() => {
    state.timer = undefined
    void flushProjectUIState(root).catch(error => showToast('error', `保存编辑位置失败：${String(error)}`))
  }, 300)
}

export async function flushProjectUIState(root: string): Promise<void> {
  const state = entry(root)
  if (state.timer) { clearTimeout(state.timer); state.timer = undefined }
  if (state.saving) { await state.saving; return flushProjectUIState(root) }
  if (!Object.keys(state.pending).length && !state.pendingViews.size) return
  // A failed/corrupt initial read cannot be replaced with a default configuration.
  await loadProjectUIState(root)
  if (state.saving) { await state.saving; return flushProjectUIState(root) }
  const patch = state.pending
  const views = new Map(state.pendingViews)
  state.pending = {}
  state.pendingViews.clear()
  const work = (async () => {
    try {
      let value = Object.keys(patch).length
        ? await window.electronAPI.patchProjectUIState(root, patch)
        : await loadProjectUIState(root)
      for (const [path, viewState] of views) value = await window.electronAPI.patchProjectEditorViewState(root, path, viewState)
      state.value = mergeEditorViews(mergeProjectUIState(value, state.pending), state.pendingViews)
      publish(state)
    } catch (error) {
      state.pending = mergeProjectUIState(patch, state.pending)
      const newer = state.pendingViews
      state.pendingViews = new Map([...views, ...newer])
      throw error
    }
  })()
  state.saving = work
  try { await work } finally { state.saving = undefined }
  if (Object.keys(state.pending).length || state.pendingViews.size) await flushProjectUIState(root)
}

/** Includes old projects with pending changes; a rejected write prevents closing. */
export async function flushProjectUIStates(): Promise<void> {
  await Promise.all([...projects.keys()].map(flushProjectUIState))
}

export async function releaseProjectUIState(root: string, stillInactive = () => true): Promise<void> {
  const state = projects.get(root)
  if (!state) return
  await flushProjectUIState(root)
  if (state.loading) await state.loading
  if (!stillInactive()) return
  if (state.listeners.size) throw new Error('项目界面状态仍在使用，暂不能释放')
  projects.delete(root)
}
