import type { ResourceChange } from '../../../../shared/project-ref'
import type { TurnFileChange } from '../../../../shared/turn-changes'
import type { ResourceScope, ResourceAccess } from '../../runtime/runtime-config'

export interface AiToolExecutionContext {
  memoryAccess?: 'none' | 'read' | 'write'
  rootPath: string | null
  onFilesCommitted?: (files: readonly TurnFileChange[]) => void
  workspaceReadPaths?: readonly string[]
  resourceAccess?: Partial<Record<ResourceScope, ResourceAccess>>
  resourceSearchScopes?: Array<ResourceScope | 'memory'>
  signal?: AbortSignal
  sendResourceChanged?: (payload: ResourceChange) => void
}
