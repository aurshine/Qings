import { flushChatOperations } from '../features/chat/lifecycle'
import { showToast } from '../utils/toastManager'
import { releaseProjectUIState } from '../hooks/project-ui-state'
import { releaseRegisteredProjectCaches } from '../hooks/project-release-registry'
import { releaseProjectDocuments } from '../hooks/useRecoverableSave'

let activeProject: string | null = null
const inactiveProjects = new Set<string>()
const releases = new Map<string, Promise<void>>()

export function releaseInactiveProject(projectRef: string): Promise<void> {
  if (activeProject === projectRef) return Promise.resolve()
  const existing = releases.get(projectRef)
  if (existing) return existing
  const stillInactive = () => activeProject !== projectRef
  const release = (async () => {
    await flushChatOperations(projectRef)
    if (activeProject === projectRef) return
    await releaseProjectDocuments(projectRef, stillInactive)
    if (!stillInactive()) return
    await releaseProjectUIState(projectRef, stillInactive)
    if (activeProject === projectRef) return
    await releaseRegisteredProjectCaches(projectRef, stillInactive)
    if (activeProject === projectRef) return
    await window.electronAPI.releaseProject(projectRef)
    inactiveProjects.delete(projectRef)
  })().finally(() => { releases.delete(projectRef) })
  releases.set(projectRef, release)
  return release
}

/** The project switch has already been authorized by main; retire every older mount after durable teardown. */
export function activateProject(projectRef: string | null): void {
  const previous = activeProject
  activeProject = projectRef
  if (projectRef) inactiveProjects.delete(projectRef)
  if (previous && previous !== projectRef) inactiveProjects.add(previous)
  for (const inactive of inactiveProjects) {
    void releaseInactiveProject(inactive).catch(error => {
      if (activeProject !== inactive) showToast('error', `释放旧项目失败：${String(error)}`)
    })
  }
}
