import type { PlotSketchOrder } from './app-contracts'

/** Opaque mount identity issued by project:setCurrentPath, authorized for this app run.
 * Paths selected by a dialog are candidates until the main process opens them.
 */
export type ProjectRef = string

interface ProjectResourceIdentity {
  projectRef: ProjectRef
  resourceId: string
  /** Monotonic project notification revision; document CAS still uses its digest. */
  revision: number
}

export type ProjectResourceSnapshot<T> = T & ProjectResourceIdentity

export type ResourceChangeKind = 'content' | 'metadata' | 'structure' | 'deleted'

/** Domain notification, before desktop attaches the authorized project and revision. */
export interface ResourceChange {
  scope: 'workspace' | 'plot' | 'skills'
  resourceId: string
  kind: ResourceChangeKind
  path?: string
  previousPath?: string
  resourceIds?: string[]
  plotOrder?: PlotSketchOrder
}

export type ProjectResourceChange = ResourceChange & ProjectResourceIdentity

/** A view accepts results only from the project and request generation it requested. */
export class ProjectRequestGuard {
  private generation = 0
  constructor(private projectRef: ProjectRef | null) {}
  switchProject(projectRef: ProjectRef | null) { this.projectRef = projectRef; this.generation++ }
  begin() {
    const generation = ++this.generation
    const projectRef = this.projectRef
    return (result: { projectRef: ProjectRef }) => projectRef !== null
      && result.projectRef === projectRef && this.projectRef === projectRef && this.generation === generation
  }
}
