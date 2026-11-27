import { sha256Hex } from '../desktop/content-hash'
import type { CreativeMemoryDocument, MemorySummary } from '../../shared/app-contracts'
import { changeResources, getProjectVfs, MEMORY_ENTRY } from './project-vfs'
import { documentChange, type ResourceMutation } from './resource-mutation'
import { checkDigest, requireDocument, requireResourceScope } from './resource-validation'
import { childPath, VfsError, type Snapshot } from './vfs'

const MEMORY_ROOT = '/memory'
const MAX_MEMORY_EDITS = 100

export async function listMemoryDocuments(root: string): Promise<MemorySummary[]> {
  return (await getProjectVfs(root)).query(MEMORY_ROOT, async tx => {
    const items: MemorySummary[] = []
    async function visit(directory: string) {
      for (const child of (await tx.peek(directory))?.children ?? []) {
        const path = childPath(directory, child.name)
        if (child.kind === 'directory') await visit(path)
        else items.push({ path, name: path.slice(MEMORY_ROOT.length + 1, -3) })
      }
    }
    await visit(MEMORY_ROOT)
    return items
  })
}

function memory(entry: Snapshot): CreativeMemoryDocument {
  requireDocument(entry)
  return { path: entry.path, exists: true, content: entry.content, digest: sha256Hex(entry.raw), diagnostics: entry.diagnostics.map(item => item.message) }
}

export async function readCreativeMemory(root: string, address = MEMORY_ENTRY) {
  requireResourceScope(address, MEMORY_ROOT)
  return (await getProjectVfs(root)).query(address, async tx => memory(await tx.snapshot(address)))
}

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

export async function saveCreativeMemory(root: string, address: string, content: string, digest: string): Promise<ResourceMutation<CreativeMemoryDocument>> {
  requireResourceScope(address, MEMORY_ROOT)
  if (typeof content !== 'string') throw new VfsError('INVALID_FORMAT', '记忆保存参数无效')
  const { value, changed } = await changeResources(root, [address], async tx => {
    checkDigest(requireDocument(await tx.snapshot(address)), digest)
    await tx.content(address, content)
    return memory(await tx.snapshot(address))
  })
  return { value, change: changed ? documentChange('workspace', address, 'content') : undefined }
}

export interface MemoryEdit { path: string; digest: string | null; content: string | null; destination?: string }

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
