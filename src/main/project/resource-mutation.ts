import type { ResourceChange, ResourceChangeKind } from '../../shared/project-ref'

export interface ResourceMutation<T> {
  value: T
  change?: ResourceChange
}

export function documentChange(scope: ResourceChange['scope'], path: string, kind: ResourceChangeKind): ResourceChange {
  return { scope, resourceId: path, path, kind }
}
