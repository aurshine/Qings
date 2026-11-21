import type { FileNode } from '../../../shared/app-contracts'
import type { ProjectWritingStatistics } from '../../../shared/manuscript'

export interface WorkspaceSnapshot { tree: FileNode[]; statistics: ProjectWritingStatistics | null }
export class ProjectWorkspaceResources {
  snapshot: WorkspaceSnapshot = { tree: [], statistics: null }
  listeners = new Set<() => void>()
  private pending: Promise<WorkspaceSnapshot> | null = null
  private treeDirty = false
  private allCounts = false
  private paths = new Set<string>()
  private released = false
  constructor(readonly projectRef: string) {}
  refresh(tree = false, paths?: string[]): Promise<WorkspaceSnapshot> {
    if (this.released) return Promise.reject(new Error('项目资源缓存已释放'))
    this.treeDirty ||= tree
    if (!paths || !this.snapshot.statistics) this.allCounts = true
    else for (const path of paths) this.paths.add(path)
    if (this.pending) return this.pending
    const request = Promise.resolve().then(async () => {
      while (this.treeDirty || this.allCounts || this.paths.size) {
        const readTree = this.treeDirty, all = this.allCounts || readTree
        const paths = [...this.paths]
        this.treeDirty = false; this.allCounts = false; this.paths.clear()
        const tree = readTree ? await window.electronAPI.getDirectoryTree('/fiction', this.projectRef) : this.snapshot.tree
        let statistics = await window.electronAPI.getProjectWritingStatistics(this.projectRef, all ? undefined : paths)
        if (this.released) break
        if (!all && this.snapshot.statistics) {
          const files = { ...this.snapshot.statistics.files }
          for (const path of paths) delete files[path]
          Object.assign(files, statistics.files)
          statistics = { files, total: Object.values(files).reduce((total, count) => total + count, 0) }
        }
        this.snapshot = { tree, statistics }
        for (const listener of this.listeners) listener()
      }
      return this.snapshot
    }).finally(() => { if (this.pending === request) this.pending = null })
    this.pending = request
    return request
  }
  async release(stillInactive = () => true): Promise<void> {
    await this.pending?.catch(() => {})
    if (!stillInactive()) return
    this.released = true
    this.treeDirty = false; this.allCounts = false; this.paths.clear()
    this.listeners.clear()
    this.snapshot = { tree: [], statistics: null }
  }
}
