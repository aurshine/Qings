import type { MemoryEdit } from '../../shared/app-contracts'
import { changeResources, getProjectVfs, MEMORY_ENTRY } from './project-vfs'
import { documentChange, type ResourceMutation } from './resource-mutation'
import { checkDigest, requireDocument, requireResourceScope } from './resource-validation'
import { VfsError } from './vfs'

const MEMORY_ROOT = '/memory'
const MAX_MEMORY_EDITS = 100

export async function readMemoryForPrompt(root: string, signal?: AbortSignal): Promise<ResourceMutation<string>> {
  const pool = await getProjectVfs(root)
  const current = await pool.query(MEMORY_ENTRY, tx => tx.peek(MEMORY_ENTRY), signal)
  const { value: entry, changed } = current ? { value: current, changed: false } : await changeResources(root, [MEMORY_ENTRY], async tx => {
    if (!await tx.exist(MEMORY_ENTRY)) await tx.declare(MEMORY_ENTRY, 'file')
    return tx.snapshot(MEMORY_ENTRY)
  }, { signal })
  if (entry.kind !== 'file') throw new VfsError('INVALID_FORMAT', '记忆简报地址必须声明为文件', MEMORY_ENTRY)
  return {
    value: entry.raw,
    change: changed ? { ...documentChange('workspace', MEMORY_ROOT, 'structure'), path: MEMORY_ENTRY } : undefined,
  }
}

export async function editMemory(root: string, edits: readonly MemoryEdit[]): Promise<ResourceMutation<void>> {
  if (!Array.isArray(edits) || !edits.length || edits.length > MAX_MEMORY_EDITS) throw new VfsError('INVALID_FORMAT', '记忆计划无效')
  const { changed } = await changeResources(root, [MEMORY_ROOT], async tx => {
    for (const edit of edits) {
      requireResourceScope(edit.path, MEMORY_ROOT)
      if (edit.destination !== undefined) requireResourceScope(edit.destination, MEMORY_ROOT)
      if (edit.digest === null) {
        if (typeof edit.content !== 'string' || edit.destination) throw new VfsError('INVALID_FORMAT', '记忆创建参数无效')
        await tx.declare(edit.path, 'file')
        if (edit.content) await tx.content(edit.path, edit.content)
        continue
      }
      checkDigest(requireDocument(await tx.snapshot(edit.path)), edit.digest)
      if (edit.destination) {
        if (typeof edit.content === 'string') await tx.content(edit.path, edit.content)
        await tx.move(edit.path, edit.destination)
      } else if (edit.content === null) await tx.delete(edit.path)
      else if (typeof edit.content === 'string') await tx.content(edit.path, edit.content)
      else throw new VfsError('INVALID_FORMAT', '记忆正文无效')
    }
  })
  return {
    value: undefined,
    change: changed ? {
      ...documentChange('workspace', MEMORY_ROOT, 'structure'),
      resourceIds: edits.flatMap(edit => edit.destination ? [edit.path, edit.destination] : [edit.path]),
    } : undefined,
  }
}
