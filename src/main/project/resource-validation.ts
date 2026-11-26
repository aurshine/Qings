import { workspaceAreas } from '../../shared/workspace-area'
import type { Snapshot } from './vfs'
import { childPath, isWithinMount, segments, validName, VfsError } from './vfs'
import { sha256Hex } from '../desktop/content-hash'

export function requireResourceScope(path: string, scope: string): void {
  if (!isWithinMount(path, scope)) throw new VfsError('INVALID_PATH', '资源不属于此工作区')
}

export function requireDocument(entry: Snapshot): Snapshot {
  if (entry.kind !== 'file') throw new VfsError('INVALID_PATH', '需要文档地址', entry.path)
  return entry
}

export function checkDigest(entry: Snapshot, expected?: string): void {
  if (typeof expected !== 'string' || sha256Hex(entry.raw) !== expected) throw new VfsError('CONFLICT', '资源版本已变化', entry.path)
}

export function directChild(parent: string, name: string): string {
  if (typeof name !== 'string' || !validName(name)) throw new VfsError('INVALID_PATH', '资源名称无效')
  return childPath(parent, name)
}

export function workspaceArea(address: string) {
  const [head] = segments(address)
  const area = workspaceAreas.find(item => item === head)
  if (!area) throw new VfsError('INVALID_PATH', '需要工作区资源地址', address)
  return area
}
