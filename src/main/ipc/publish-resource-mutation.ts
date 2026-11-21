import type { ProjectRef } from '../../shared/project-ref'
import { publishProjectResourceChanged } from '../desktop/project-context'
import type { ResourceMutation } from '../project/resource-mutation'

export function publishResourceMutation<T>(event: Electron.IpcMainInvokeEvent, ref: ProjectRef, result: ResourceMutation<T>): T {
  if (result.change) publishProjectResourceChanged(event.sender, ref, result.change)
  return result.value
}
