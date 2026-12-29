import type { MemoryEdit } from '../../shared/app-contracts'
import { sha256Hex } from '../desktop/content-hash'
import { editMemory } from './memory-service'
import { getProjectVfs, MEMORY_ENTRY } from './project-vfs'
import { requireDocument } from './resource-validation'
import { childPath, segments, VfsError } from './vfs'

export interface MemoryUpdate {
  path: string
  before: string
  after: string
  evidence: string
}

/** Apply all substitutions against the same visible body, never another proposed edit. */
function mergeLines(path: string, content: string, updates: MemoryUpdate[]) {
  const lines = content.split(/(\r\n|\r|\n)/)
  const replacements = new Map<number, string>()
  const additions = new Set<string>()
  for (const { before, after, evidence } of updates) {
    if (typeof before !== 'string' || typeof after !== 'string' || !after.trim()
      || typeof evidence !== 'string' || !evidence.trim() || /[\r\n]/.test(before + after)
      || (before && (!before.trim() || /^\s*#/.test(before)))) {
      throw new VfsError('INVALID_FORMAT', '记忆更新需要单行正文及作者依据', path)
    }
    if (!before) {
      additions.add(after)
      continue
    }
    const index = lines.indexOf(before)
    if (index === -1) throw new VfsError('MATCH_NOT_FOUND', '记忆原行不存在', path)
    if (lines.lastIndexOf(before) !== index || replacements.has(index)) {
      throw new VfsError('MATCH_AMBIGUOUS', '记忆原行重复或被多次修改', path)
    }
    replacements.set(index, after)
  }
  for (const [index, after] of replacements) lines[index] = after
  for (const line of lines) additions.delete(line)
  const body = lines.join('')
  if (!additions.size) return body
  const newline = lines[1] ?? '\n'
  return body + (body && !/[\r\n]$/.test(body) ? newline : '') + [...additions].join(newline) + newline
}

/** One learning pass. Keep the VFS free while awaiting the model. */
export async function openMemoryLearning(root: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const pool = await getProjectVfs(root)
  const observed = new Map<string, string>()
  const bodies = new Map<string, string>()
  const topics = new Set<string>()
  await pool.query('/memory', async tx => {
    async function list(path: string): Promise<void> {
      const directory = await tx.peek(path)
      if (!directory || directory.kind !== 'directory') throw new VfsError('INVALID_PATH', '记忆目录无效', path)
      for (const child of directory.children) {
        const address = childPath(path, child.name)
        if (child.kind === 'directory') await list(address)
        else if (address !== MEMORY_ENTRY) topics.add(address)
      }
    }
    await list('/memory')
  }, signal)

  async function read(path: string) {
    signal.throwIfAborted()
    if (path !== MEMORY_ENTRY && !topics.has(path)) throw new VfsError('INVALID_PATH', '未知记忆专题', path)
    const known = bodies.get(path)
    if (known !== undefined) return known
    const file = await pool.query(path, tx => tx.peek(path), signal)
    if (!file) throw new VfsError('NOT_FOUND', '记忆文档已移除', path)
    requireDocument(file)
    if (file.diagnostics.length) throw new VfsError('INVALID_FORMAT', '记忆属性头无效', path)
    observed.set(path, sha256Hex(file.raw))
    bodies.set(path, file.content)
    return file.content
  }

  async function commit(updates: readonly MemoryUpdate[]) {
    signal.throwIfAborted()
    const documents = new Map<string, MemoryUpdate[]>()
    for (const update of updates) {
      const { path } = update
      if (!observed.has(path)) {
        const parts = segments(path)
        if (topics.has(path) || parts.length !== 2 || parts[0] !== 'memory' || !path.endsWith('.md') || parts[1] === '.md') {
          throw new VfsError('INVALID_PATH', '只能修改已读记忆或在记忆根目录新建专题', path)
        }
      }
      if (!documents.has(path)) documents.set(path, [])
      documents.get(path)!.push(update)
    }
    const edits: MemoryEdit[] = []
    for (const [path, lines] of documents) {
      const original = bodies.get(path) ?? ''
      const content = mergeLines(path, original, lines)
      if (original !== content) edits.push({ path, digest: observed.get(path) ?? null, content })
    }
    return edits.length ? (await editMemory(root, edits, { signal, observed })).change : undefined
  }

  return { brief: await read(MEMORY_ENTRY), topics: [...topics], read, commit }
}
