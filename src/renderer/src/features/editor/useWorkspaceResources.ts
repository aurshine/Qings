import { useSyncExternalStore } from 'react'
import type { FileNode } from '../../../../shared/app-contracts'
import type { ProjectWritingStatistics } from '../../../../shared/manuscript'
import type { ProjectResourceChange } from '../../../../shared/project-ref'
import type { WorkspaceArea } from '../../../../shared/workspace-area'
import { registerProjectCacheReleaser } from '../../hooks/project-release-registry'
import { showError } from '../../utils/toastManager'

interface WorkspaceSnapshot {
  tree: FileNode[]
  statistics: ProjectWritingStatistics | null
  loading: boolean
}

const empty: WorkspaceSnapshot = { tree: [], statistics: null, loading: false }
const resources = new Map<string, WorkspaceResources>()

export function changedWorkspacePaths(event: ProjectResourceChange, projectRef: string, area: WorkspaceArea): string[] {
  if (event.projectRef !== projectRef || event.scope !== 'workspace' || event.kind === 'metadata') return []
  const root = '/' + area
  const paths = event.resourceIds ?? [event.path ?? event.resourceId]
  return (event.previousPath ? [...paths, event.previousPath] : paths)
    .filter(path => path === '/' || path === root || path.startsWith(root + '/'))
}

class WorkspaceResources {
  private snapshot = empty
  private listeners = new Set<() => void>()
  private unsubscribe?: () => void
  private treeDirty = false
  private paths = new Set<string>()
  pending?: Promise<void>

  constructor(readonly projectRef: string, private area: WorkspaceArea) {}

  getSnapshot = () => this.snapshot

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) {
      this.unsubscribe = window.electronAPI.onAiResourceChanged(event => {
        const paths = changedWorkspacePaths(event, this.projectRef, this.area)
        if (!paths.length) return
        if (event.kind === 'structure' || event.kind === 'deleted') this.refreshTree()
        else if (this.area === 'fiction') {
          for (const path of paths) if (path.endsWith('.md')) this.paths.add(path)
          if (this.paths.size) this.schedule()
        }
      })
      window.addEventListener('focus', this.refreshTree)
      this.refreshTree()
    }
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size) return
      this.unsubscribe?.()
      this.unsubscribe = undefined
      window.removeEventListener('focus', this.refreshTree)
    }
  }

  private refreshTree = () => {
    this.treeDirty = true
    this.schedule()
  }

  private schedule() {
    this.pending ??= Promise.resolve().then(() => this.refresh())
  }

  private publish(update: Partial<WorkspaceSnapshot>) {
    this.snapshot = { ...this.snapshot, ...update }
    for (const listener of this.listeners) listener()
  }

  private async refresh() {
    while (this.treeDirty || this.paths.size) {
      const readTree = this.treeDirty
      const paths = readTree ? undefined : [...this.paths]
      this.treeDirty = false
      this.paths.clear()
      if (readTree) {
        this.publish({ loading: true })
        try {
          const tree = await window.electronAPI.getDirectoryTree('/' + this.area, this.projectRef)
          this.publish({ tree, loading: this.treeDirty })
        } catch (error) {
          this.publish({ loading: this.treeDirty })
          showError('刷新文件列表失败', error)
        }
      }
      if (this.area === 'fiction' && !this.treeDirty) {
        try {
          this.publish({ statistics: await this.readCounts(paths) })
        } catch (error) {
          this.publish({ statistics: null })
          showError('刷新全书字数失败', error)
        }
      }
    }
    this.pending = undefined
  }

  private async readCounts(paths?: string[]) {
    const previous = this.snapshot.statistics
    if (!paths || !previous) return window.electronAPI.getProjectWritingStatistics(this.projectRef)
    const counts = await window.electronAPI.getProjectWritingStatistics(this.projectRef, paths)
    const files = { ...previous.files }
    let total = previous.total
    for (const path of paths) {
      total -= files[path] ?? 0
      delete files[path]
    }
    Object.assign(files, counts.files)
    return { files, total: total + counts.total }
  }

  get inUse() { return this.listeners.size > 0 }
}

registerProjectCacheReleaser(async (root, stillInactive) => {
  for (const [key, workspace] of resources) {
    if (workspace.projectRef !== root) continue
    await workspace.pending
    if (!stillInactive()) return
    if (workspace.inUse) throw new Error('工作区资源仍在使用，暂不能释放')
    resources.delete(key)
  }
})

const subscribeEmpty = () => () => {}
export function useWorkspaceResources(root: string | null, area: WorkspaceArea = 'fiction') {
  const key = JSON.stringify([root, area])
  let workspace = resources.get(key)
  if (root && !workspace) {
    workspace = new WorkspaceResources(root, area)
    resources.set(key, workspace)
  }
  return useSyncExternalStore(workspace?.subscribe ?? subscribeEmpty, workspace?.getSnapshot ?? (() => empty))
}
