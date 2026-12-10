import { changeResources, getProjectVfs, partitionOf } from '../../../project/project-vfs'
import { PARTITIONS, segments, VfsError, type ResourceTransaction } from '../../../project/vfs'
import { canAccessResource } from '../../runtime/runtime-config'
import type { AiToolExecutionContext } from './tool-context'

export const resourceScopes = { fiction: 'workspace', backstage: 'plot', skill: 'skills', memory: 'memory' } as const
export const RESOURCE_PATH_DESCRIPTION = '目标资源的绝对虚拟路径（以 / 开头，/ 表示根目录）。'

export function parseReadTarget(requestedPath: string) {
  const requireDirectory = requestedPath !== '/' && requestedPath.endsWith('/') && !requestedPath.endsWith('//')
  return { path: requireDirectory ? requestedPath.slice(0, -1) : requestedPath, requireDirectory }
}

export function accessVfs(context: AiToolExecutionContext, path: string, operation: 'read' | 'write') {
  segments(path)
  const root = context.rootPath
  if (!root) throw new VfsError('CONFLICT', '项目尚未打开', path)
  const allowed = PARTITIONS.filter(partition => {
    const scope = resourceScopes[partition]
    return scope === 'memory' ? context.memoryAccess === 'write' || (operation === 'read' && context.memoryAccess === 'read')
      : canAccessResource(context.resourceAccess, scope, operation)
  })
  const area = partitionOf(path)
  if (path === '/' ? !allowed.length || (operation === 'write' && allowed.length !== PARTITIONS.length) : !allowed.some(partition => partition === area)) {
    throw new VfsError('UNSUPPORTED', '当前 Agent 无权访问此资源范围', path)
  }
  return { root, allowed, pool: () => getProjectVfs(root) }
}

export async function mutateVfs(context: AiToolExecutionContext, path: string, action: (tx: ResourceTransaction) => Promise<void>, destination?: string) {
  const { root } = accessVfs(context, path, 'write')
  if (destination !== undefined) accessVfs(context, destination, 'write')
  if (!context.sendResourceChanged) throw new VfsError('UNSUPPORTED', '此调用没有资源写入授权', path)
  const area = partitionOf(path)
  const { value, changed } = await changeResources(root, [path], async tx => {
    const entry = await tx.snapshot(path)
    await action(tx)
    const diagnostics = await tx.exist(destination ?? path) ? (await tx.snapshot(destination ?? path)).diagnostics : []
    return { kind: entry.kind, diagnostics }
  }, { onFilesCommitted: context.onFilesCommitted, signal: context.signal })
  if (changed) {
    try {
      context.sendResourceChanged({
        scope: area === 'skill' ? 'skills' : 'workspace',
        resourceId: destination ?? path,
        kind: destination || value.kind === 'directory' ? 'structure' : 'content',
        path: destination ?? path, ...(destination ? { previousPath: path } : {}),
      })
    } catch { /* A completed commit remains successful if its listener has closed. */ }
  }
  return { path, diagnostics: value.diagnostics, changed }
}
