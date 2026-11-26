import { workspaceAreas, type WorkspaceArea } from '../../../shared/workspace-area'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { ProjectWorkspaceResources } from './project-workspace-resources'
import { showError } from '../utils/toastManager'
import { registerProjectCacheReleaser } from './project-release-registry'

interface ProjectResources {
  workspace: ProjectWorkspaceResources
  workspaceUsers: number
  disposeWorkspace?: () => void
}
const resources = new Map<string, ProjectResources>()

registerProjectCacheReleaser(async (root, stillInactive) => {
  await Promise.all(workspaceAreas.map(async area => {
    const key = JSON.stringify([root, area])
    const state = resources.get(key)
    if (!state) return
    if (state.workspaceUsers) throw new Error('工作区资源仍在使用，暂不能释放')
    state.disposeWorkspace?.()
    state.disposeWorkspace = undefined
    await state.workspace.release(stillInactive)
    if (!stillInactive()) return
    if (state.workspaceUsers) throw new Error('工作区资源仍在使用，暂不能释放')
    if (resources.get(key) === state) resources.delete(key)
  }))
})

function entry(root: string, area: WorkspaceArea): ProjectResources {
  const key = JSON.stringify([root, area])
  let state = resources.get(key)
  if (!state) {
    state = { workspace: new ProjectWorkspaceResources(root, area), workspaceUsers: 0 }
    resources.set(key, state)
  }
  return state
}

const EMPTY_WORKSPACE = { tree: [], statistics: null }
export function refreshWorkspaceResources(root: string, area: WorkspaceArea = 'fiction') {
  return entry(root, area).workspace.refresh(true)
}
export function useWorkspaceResources(root: string | null, area: WorkspaceArea = 'fiction') {
  const state = root ? entry(root, area) : null
  const subscribe = useCallback((listener: () => void) => {
    state?.workspace.listeners.add(listener)
    return () => { state?.workspace.listeners.delete(listener) }
  }, [state])
  const snapshot = useSyncExternalStore(subscribe, () => state?.workspace.snapshot ?? EMPTY_WORKSPACE)
  useEffect(() => {
    if (!state || !root) return
    if (state.workspaceUsers++ === 0) {
      const refresh = (tree = false, paths?: string[]) => void state.workspace.refresh(tree, paths).catch(error => showError('刷新项目资源失败', error))
      const dispose = window.electronAPI.onAiResourceChanged(event => {
        if (event.projectRef !== root || event.scope !== 'workspace') return
        const structural = event.kind === 'structure' || event.kind === 'deleted'
        const paths = (event.resourceIds ?? [event.path ?? event.resourceId]).filter(path => path.startsWith('/' + area + '/'))
        if (structural) {
          if (event.path === '/' + area || paths.length) refresh(true)
        } else {
          const documents = paths.filter(path => path.endsWith('.md'))
          if (area === 'fiction' && documents.length) refresh(false, documents)
        }
      })
      const focus = () => refresh(true)
      window.addEventListener('focus', focus)
      state.disposeWorkspace = () => { dispose(); window.removeEventListener('focus', focus) }
      refresh(true)
    }
    return () => { if (--state.workspaceUsers === 0) { state.disposeWorkspace?.(); state.disposeWorkspace = undefined } }
  }, [root, state, area])
  return snapshot
}
