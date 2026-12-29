import type { MemoryEdit } from '../../shared/app-contracts'
import { hasEditorDraft } from './editor-draft-store'
import { changeResources, getProjectVfs, MEMORY_ENTRY } from './project-vfs'
import { documentChange, type ResourceMutation } from './resource-mutation'
import { checkDigest, requireDocument, requireResourceScope } from './resource-validation'
import { formatContent, VfsError } from './vfs'

const MEMORY_ROOT = '/memory'
const MAX_MEMORY_EDITS = 100

// Derive the preview from the same VFS snapshot as the brief. Never persist a
// second copy: removing an index entry or correcting a line takes effect next turn.
async function creativePreview(root: string, signal?: AbortSignal) {
  const pool = await getProjectVfs(root)
  return pool.query('/memory', async tx => {
    const entry = await tx.peek(MEMORY_ENTRY)
    if (!entry) return
    if (entry.kind !== 'file') throw new VfsError('INVALID_FORMAT', '记忆简报地址必须声明为文件', MEMORY_ENTRY)
    const topics = new Set<string>()
    for (const match of entry.content.matchAll(/^- (\/memory\/[^/\\\r\n]+\.md)\r?$/gm)) {
      if (match[1] !== MEMORY_ENTRY) topics.add(match[1])
    }
    if (!topics.size) return entry.raw
    const directory = await tx.peek('/memory')
    if (!directory || directory.kind !== 'directory') return entry.raw
    const groups: string[][] = []
    for (const child of directory.children) {
      const path = '/memory/' + child.name
      if (child.kind !== 'file' || !topics.has(path)) continue
      const topic = await tx.peek(path)
      if (topic?.kind !== 'file') continue
      const lines = topic.content.split(/\r?\n/).filter(line => /^- 【(?:要求|偏好) · [^】]+】./.test(line))
      if (lines.length) groups.push(lines)
      if (groups.length === 8) break
    }
    let preview = ''
    while (groups.some(lines => lines.length)) {
      for (const lines of groups) {
        const line = lines.pop()
        if (line && preview.length + line.length < 2400) preview += '\n' + line
      }
    }
    return preview ? entry.raw + '\n\n## 创作专题摘录（仅供本轮参考）' + preview : entry.raw
  }, signal)
}

export async function readMemoryForPrompt(root: string, signal?: AbortSignal): Promise<ResourceMutation<string>> {
  const current = await creativePreview(root, signal)
  if (current !== undefined) return { value: current }
  const { value: entry, changed } = await changeResources(root, [MEMORY_ENTRY], async tx => {
    if (!await tx.exist(MEMORY_ENTRY)) await tx.declare(MEMORY_ENTRY, 'file')
    return tx.snapshot(MEMORY_ENTRY)
  }, { signal })
  if (entry.kind !== 'file') throw new VfsError('INVALID_FORMAT', '记忆简报地址必须声明为文件', MEMORY_ENTRY)
  return {
    value: entry.raw,
    change: changed ? { ...documentChange('workspace', MEMORY_ROOT, 'structure'), path: MEMORY_ENTRY } : undefined,
  }
}

export async function editMemory(root: string, edits: readonly MemoryEdit[],
  learning?: { signal: AbortSignal; observed: ReadonlyMap<string, string> }): Promise<ResourceMutation<void>> {
  if (!Array.isArray(edits) || !edits.length || edits.length > MAX_MEMORY_EDITS) throw new VfsError('INVALID_FORMAT', '记忆计划无效')
  const { changed } = await changeResources(root, [MEMORY_ROOT], async tx => {
    // A background decision may depend on the brief even when only a topic changes.
    if (learning) {
      for (const [path, digest] of learning.observed) {
        requireResourceScope(path, MEMORY_ROOT)
        const file = await tx.peek(path)
        if (!file) throw new VfsError('CONFLICT', '记忆文档已移除', path)
        checkDigest(requireDocument(file), digest)
      }
    }
    for (const edit of edits) {
      requireResourceScope(edit.path, MEMORY_ROOT)
      if (edit.destination !== undefined) requireResourceScope(edit.destination, MEMORY_ROOT)
      if (edit.digest === null) {
        if (typeof edit.content !== 'string' || edit.destination) throw new VfsError('INVALID_FORMAT', '记忆创建参数无效')
        if (learning && (await tx.storedFile(edit.path, 'file')).raw !== null) throw new VfsError('CONFLICT', '专题地址已有文件', edit.path)
        await tx.declare(edit.path, 'file')
        // Stage a new background file without materializing an empty file on a failed plan.
        if (learning) await tx.writeRestored(edit.path, formatContent('', edit.content))
        else if (edit.content) await tx.content(edit.path, edit.content)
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
    if (learning) {
      for (const { path } of edits) {
        if (hasEditorDraft(root, path)) throw new VfsError('CONFLICT', '记忆有未保存的编辑草稿', path)
      }
    }
  }, { signal: learning?.signal })
  return {
    value: undefined,
    change: changed ? {
      ...documentChange('workspace', MEMORY_ROOT, 'structure'),
      resourceIds: edits.flatMap(edit => edit.destination ? [edit.path, edit.destination] : [edit.path]),
    } : undefined,
  }
}
