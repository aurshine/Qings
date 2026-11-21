import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { ProjectWorkspaceResources } from './project-workspace-resources'
import { showToast } from '../utils/toastManager'
import { registerProjectCacheReleaser } from './project-release-registry'

interface ProjectResources {
  workspace: ProjectWorkspaceResources
  workspaceUsers: number
  disposeWorkspace?: () => void
}
const resources = new Map<string, ProjectResources>()

registerProjectCacheReleaser(async (root, stillInactive) => {
  const state = resources.get(root)
  if (!state) return
  if (state.workspaceUsers) throw new Error('工作区资源仍在使用，暂不能释放')
  state.disposeWorkspace?.()
  state.disposeWorkspace = undefined
  await state.workspace.release(stillInactive)
  if (!stillInactive()) return
  if (state.workspaceUsers) throw new Error('工作区资源仍在使用，暂不能释放')
  if (resources.get(root) === state) resources.delete(root)
})

function entry(root: string): ProjectResources {
  let state = resources.get(root)
  if (!state) {
    state = { workspace: new ProjectWorkspaceResources(root), workspaceUsers: 0 }
    resources.set(root, state)
  }
  return state
}

const EMPTY_WORKSPACE = { tree: [], statistics: null }
export function refreshWorkspaceResources(root: string) {
  return entry(root).workspace.refresh(true)
}
export function useWorkspaceResources(root: string | null) {
  const state = root ? entry(root) : null
  const subscribe = useCallback((listener: () => void) => {
    state?.workspace.listeners.add(listener)
    return () => { state?.workspace.listeners.delete(listener) }
  }, [state])
  const snapshot = useSyncExternalStore(subscribe, () => state?.workspace.snapshot ?? EMPTY_WORKSPACE)
  useEffect(() => {
    if (!state || !root) return
    if (state.workspaceUsers++ === 0) {
      const refresh = (tree = false, paths?: string[]) => void state.workspace.refresh(tree, paths).catch(error => showToast('error', String(error)))
      const dispose = window.electronAPI.onAiResourceChanged(event => {
        if (event.projectRef !== root || event.scope !== 'workspace') return
        const structural = event.kind === 'structure' || event.kind === 'deleted'
        const paths = (event.resourceIds ?? [event.path ?? event.resourceId]).filter(path => path.startsWith('/fiction/'))
        if (structural) {
          if (event.path === '/fiction' || paths.length) refresh(true)
        } else {
          const documents = paths.filter(path => path.endsWith('.md'))
          if (documents.length) refresh(false, documents)
        }
      })
      const focus = () => refresh(true)
      window.addEventListener('focus', focus)
      state.disposeWorkspace = () => { dispose(); window.removeEventListener('focus', focus) }
      refresh(true)
    }
    return () => { if (--state.workspaceUsers === 0) { state.disposeWorkspace?.(); state.disposeWorkspace = undefined } }
  }, [root, state])
  return snapshot
}
