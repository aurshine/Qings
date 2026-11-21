import type { FileNode, ResourceDirectoryEntry } from '../../shared/app-contracts'
import type { ResourceChangeKind } from '../../shared/project-ref'
import { changeResources, getProjectVfs } from './project-vfs'
import { documentChange, type ResourceMutation } from './resource-mutation'
import { directChild, requireResourceScope } from './resource-validation'
import { childPath, parentPath, VfsError, type ResourceTransaction } from './vfs'

const FICTION_ROOT = '/fiction'
type TreeReply = { success: true; path: string; status: 'committed' | 'unchanged' } | { success: false; error: string }
type View = Pick<ResourceTransaction, 'snapshot'>

async function readChildren(tx: View, parent: string): Promise<FileNode[]> {
  const entry = await tx.snapshot(parent)
  if (entry.kind !== 'directory') throw new VfsError('INVALID_PATH', '需要目录地址', parent)
  const result: FileNode[] = []
  for (const child of entry.children) {
    const path = childPath(parent, child.name)
    result.push({
      id: path, parentId: parent, name: child.name, path, relativePath: path,
      isDirectory: child.kind === 'directory',
      ...(child.kind === 'directory' && path !== FICTION_ROOT && parent !== '/' ? { children: await readChildren(tx, path) } : {}),
    })
  }
  return result
}

export async function projectTree(root: string, path: string) {
  if (path !== '/') requireResourceScope(path, FICTION_ROOT)
  return (await getProjectVfs(root)).query(path, tx => readChildren(tx, path))
}

export async function listResourceDirectory(root: string, path: string): Promise<ResourceDirectoryEntry[]> {
  const children = await (await getProjectVfs(root)).listDirectory(path)
  return children.map(({ name, kind }) => ({ name, kind, path: childPath(path, name) }))
}

async function mutateTree(root: string, address: string, action: (tx: ResourceTransaction) => Promise<string>,
  kind: ResourceChangeKind = 'structure', previousPath?: string): Promise<ResourceMutation<TreeReply>> {
  try {
    requireResourceScope(address, FICTION_ROOT)
    const { value: path, changed } = await changeResources(root, [address], action)
    return {
      value: { success: true, path, status: changed ? 'committed' : 'unchanged' },
      change: changed ? { ...documentChange('workspace', path, kind), ...(previousPath ? { previousPath } : {}) } : undefined,
    }
  } catch (error) {
    return { value: { success: false, error: error instanceof Error ? error.message : '资源操作失败' } }
  }
}

export function createTreeEntry(root: string, parent: string, name: string, kind: 'file' | 'directory') {
  return mutateTree(root, parent, async tx => {
    const destination = directChild(parent, name)
    await tx.declare(destination, kind)
    return destination
  })
}

export function reorderFiles(root: string, parent: string, paths: readonly string[]) {
  return mutateTree(root, parent, async tx => {
    if (!Array.isArray(paths)) throw new VfsError('INVALID_FORMAT', '排序清单无效')
    const items = new Map((await tx.snapshot(parent)).children.map(child => [childPath(parent, child.name), child.name]))
    await tx.order(parent, paths.map(address => items.get(address) ?? ''))
    return parent
  })
}

export function renameTreeEntry(root: string, source: string, name: string) {
  return mutateTree(root, source, async tx => {
    const target = directChild(parentPath(source), name)
    await tx.move(source, target)
    return target
  }, 'structure', source)
}

export function moveTreeEntry(root: string, source: string, parent: string) {
  return mutateTree(root, source, async tx => {
    const target = directChild(parent, source.split('/').at(-1)!)
    await tx.move(source, target)
    return target
  }, 'structure', source)
}

export function deleteTreeEntry(root: string, address: string) {
  return mutateTree(root, address, async tx => {
    await tx.delete(address)
    return address
  }, 'deleted')
}

export function copyTreeEntry(root: string, source: string) {
  return mutateTree(root, source, async tx => {
    const original = await tx.snapshot(source)
    const extension = original.kind === 'file' ? '.md' : ''
    const base = source.split('/').at(-1)!.slice(0, extension ? -extension.length : undefined)
    for (let index = 0; ; index++) {
      const suffix = ' copy' + (index ? ' ' + index : '')
      const destination = childPath(parentPath(source), [...base].slice(0, 20 - suffix.length).join('') + suffix + extension)
      try { await tx.copy(source, destination); return destination }
      catch (error) {
        if (!(error instanceof VfsError) || error.code !== 'CONFLICT' || error.path !== destination) throw error
      }
    }
  })
}

export async function revealAddress(root: string, path: string, show: (filename: string) => void): Promise<void> {
  requireResourceScope(path, FICTION_ROOT)
  return (await getProjectVfs(root)).showInFileManager(path, show)
}
