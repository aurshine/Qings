import { lstat, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { logError } from '../desktop/debug-log'
import { writeBinaryFileAtomic } from '../desktop/atomic-write'
import { assertProjectCommitsReady, commitProjectPlan, ProjectCommitError, type ProjectFileCommit } from './project-commit'
import type { RecordedTurnChange } from './turn-change-store'
import { workspaceAreas } from '../../shared/workspace-area'
import { RESOURCE_BYTE_LIMITS } from '../../shared/resource-limits'
import { childPath, formatAttribute, formatContent, parseResourceText, segments, DIRECTORY_FILE, Vfs, VfsError, type Change, type Child, type ResourceTransaction } from './vfs'

export const PARTITIONS = ['fiction', 'backstage', 'skill', 'memory'] as const
export const MEMORY_ENTRY = '/memory/memory.md'
const bundledSkills = ['custom-skill-creator', 'fiction-style-analysis', 'media-design', 'media-translator']
const projects = new Map<string, Promise<Vfs>>()
let templates = path.resolve('resources/ai')

export function configureProjectVfs(root: string): void { templates = root }

function ready(root: string): void {
  try { assertProjectCommitsReady(root) }
  catch (error) {
    if (error instanceof ProjectCommitError) throw new VfsError('CONFLICT', '项目存在待恢复提交，请重新打开项目完成恢复')
    throw error
  }
}

export function vfsCommitAddress(root: string, physicalPath: string): string {
  return 'vfs:' + path.relative(root, physicalPath).split(path.sep).join('/')
}

async function persistVfs(root: string, changes: readonly Change[], additional: readonly ProjectFileCommit[] = []): Promise<void> {
  const files = new Map(additional.map(file => [file.path, file]))
  for (const change of changes) {
    const address = vfsCommitAddress(root, change.physicalPath)
    const guard = files.get(address)
    if (guard && guard.before !== change.before) throw new VfsError('CONFLICT', '资源已被外部修改', change.path)
    files.set(address, { path: address, before: change.before, after: change.after })
  }
  const result = await commitProjectPlan(root, [...files.values()])
  if (result.status !== 'committed' && result.status !== 'unchanged') {
    logError('project.vfs.commit', new ProjectCommitError(result), { operationId: result.operationId })
    throw new VfsError(result.status === 'conflict' || result.status === 'pending' ? 'CONFLICT' : 'IO_ERROR',
      result.status === 'pending' ? '提交尚待恢复，请重新打开项目' : result.status === 'conflict' ? '资源已被外部修改，请重新打开项目' : '资源保存失败')
  }
}

type FileView = Pick<ResourceTransaction, 'peek'>

async function changedFiles(changes: readonly Change[], before: FileView, after: FileView): Promise<RecordedTurnChange[]> {
  const visited = new Set<string>()
  const files: RecordedTurnChange[] = []
  const staged = new Map(changes.map(change => [change.path, change.after]))
  async function compare(address: string): Promise<void> {
    if (visited.has(address)) return
    visited.add(address)
    const previous = await before.peek(address)
    const current = await after.peek(address)
    const oldText = previous?.raw ?? null
    const newText = current?.raw ?? null
    if (oldText !== newText) {
      const filePath = (current ?? previous)?.kind === 'directory' ? childPath(address, DIRECTORY_FILE) : address
      const detached = !current && previous ? { detached: staged.get(address) ?? previous.raw } : {}
      files.push({ path: filePath, before: oldText, after: newText, ...detached })
    }
    // Declarations can attach or detach files without writing their contents.
    const oldChildren = new Map(previous?.children.map(child => [child.name, child.kind]))
    const newChildren = new Map(current?.children.map(child => [child.name, child.kind]))
    for (const name of new Set([...oldChildren.keys(), ...newChildren.keys()])) {
      if (oldChildren.get(name) !== newChildren.get(name)) await compare(childPath(address, name))
    }
  }
  for (const change of changes) if (change.before !== change.after) await compare(change.path)
  return files
}

export function skillDefinition(address: string, raw: string) {
  const name = address.split('/')[2]
  const { attributes, error, content: body } = parseResourceText(raw)
  const description = attributes.description
  const disabled = attributes['disable-model-invocation']
  if (error || attributes.name !== name || !/^[\p{Ll}\p{N}]+(?:-[\p{Ll}\p{N}]+)*$/u.test(name)
    || [...name].length > 64 || typeof description !== 'string' || !description.trim() || [...description].length > 1024
    || (Object.hasOwn(attributes, 'disable-model-invocation') && typeof disabled !== 'boolean') || !body.trim()) {
    throw new VfsError('INVALID_FORMAT', 'Skill 需要匹配目录的 name、有效的 description、非空正文及可选的布尔调用开关', address)
  }
  return { name, description, disabled: disabled === true, body }
}

function maxBytes(address: string): number {
  if (address === MEMORY_ENTRY) return RESOURCE_BYTE_LIMITS.memoryEntry
  const scope = partitionOf(address)
  return scope === 'backstage' || scope === 'skill' || scope === 'memory' ? RESOURCE_BYTE_LIMITS[scope] : RESOURCE_BYTE_LIMITS.fiction
}

async function validateTotals(tx: ResourceTransaction, scopes: ReadonlySet<string>) {
  for (const partition of ['skill', 'memory']) {
    if (!scopes.has(partition)) continue
    const limit = partition === 'skill' ? RESOURCE_BYTE_LIMITS.skillsTotal : RESOURCE_BYTE_LIMITS.memoryTotal
    let bytes = 0
    for await (const { path: address, size } of tx.usage('/' + partition)) {
      if (size > maxBytes(address)) throw new VfsError('INVALID_FORMAT', '资源超过单文件容量上限', address)
      bytes += size
      if (bytes > limit) throw new VfsError('INVALID_FORMAT', '分区超过资源总量上限', '/' + partition)
    }
  }
}

export function partitionOf(address: string): string { return address.split('/')[1] ?? '' }

export function isDocumentAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const parts = segments(value)
    return parts.length > 1 && PARTITIONS.some(partition => partition === parts[0]) && parts.at(-1) !== '.md' && (value.endsWith('.md') || workspaceAreas.some(area => area === parts[0]))
  } catch (error) {
    if (error instanceof VfsError && error.code === 'INVALID_PATH') return false
    throw error
  }
}

export function validateManuscriptContent(content: unknown): asserts content is string {
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > RESOURCE_BYTE_LIMITS.fiction) {
    throw new VfsError('INVALID_FORMAT', '文稿内容无效或超过 32 MiB')
  }
}

export async function changeResources<T>(root: string, addresses: readonly string[], action: (tx: ResourceTransaction) => Promise<T>,
  options: { onFilesCommitted?: (files: readonly RecordedTurnChange[]) => void; signal?: AbortSignal; additionalFiles?: () => readonly ProjectFileCommit[] } = {},
): Promise<{ value: T; changed: boolean }> {
  const pool = await getProjectVfs(root)
  let changed = false
  const scopes = new Set(addresses.map(partitionOf))
  const value = await pool.transaction(addresses[0] ?? '/', async tx => {
    const result = await action(tx)
    await validateTotals(tx, scopes)
    return result
  }, {
    signal: options.signal,
    async commit(changes, view, baseline) {
      const files = options.onFilesCommitted ? await changedFiles(changes, baseline, view) : undefined
      if (options.signal?.aborted) throw new VfsError('CANCELLED', '资源操作已取消')
      await persistVfs(root, changes, options.additionalFiles?.())
      changed = changes.some(change => change.before !== change.after)
      if (files?.length) {
        try { options.onFilesCommitted?.(files) }
        catch (error) { logError('project.vfs.committedFiles', error) }
      }
    },
  })
  return { value, changed }
}

function assemble(root: string): Vfs {
  const pool = new Vfs(root, {
    fixedRoots: PARTITIONS,
    readLimit: (address, kind) => kind === 'file' ? maxBytes(address) : RESOURCE_BYTE_LIMITS.fiction,
    checkReady: () => ready(root),
    commit: changes => persistVfs(root, changes),
    log: (error, address, phase) => logError('project.vfs.' + phase, error, { address }),
    validateChild(parent, child) {
      const partition = partitionOf(parent)
      const title = child.kind === 'file' ? child.name.slice(0, -3) : child.name
      if (partition !== 'skill' && [...title].length > 20) throw new VfsError('INVALID_FORMAT', '资源名称不能超过 20 个字符', parent)
    },
  })
  const common = pool.mount('/', '.Qings/vfs')
  pool.mount('/fiction', '.')
  const backstage = pool.mount('/backstage', '.Qings/vfs/backstage')
  pool.mount('/memory', '.Qings/vfs/memory')
  const skill = pool.mount('/skill', '.Qings/vfs/skill')
  common.prepare_edit_hook = (address, _, candidate) => {
    if (Buffer.byteLength(candidate) > RESOURCE_BYTE_LIMITS.fiction) throw new VfsError('INVALID_FORMAT', '资源超过单文件容量上限', address)
  }
  backstage.prepare_edit_hook = (address, _, raw) => {
    if (Buffer.byteLength(raw) > maxBytes(address)) throw new VfsError('INVALID_FORMAT', '幕后企划超过容量上限', address)
  }
  skill.prepare_edit_hook = (address, _, raw) => {
    if (/^\/skill\/[^/]+\/SKILL\.md$/.test(address)) skillDefinition(address, raw)
  }
  return pool
}

async function bundledChildren(source: string): Promise<Child[]> {
  const entries = (await readdir(source, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
  return entries.flatMap<Child>(entry => {
    if (entry.isDirectory()) return [{ name: entry.name, kind: 'directory' as const }]
    if (entry.isFile() && entry.name.endsWith('.md')) return [{ name: entry.name, kind: 'file' as const }]
    return []
  })
}

async function* bundledTree(source: string, address: string): AsyncIterable<{ path: string; raw: string; kind: 'file' | 'directory' }> {
  const children = await bundledChildren(source)
  const raw = formatAttribute('', address, 'children', children.map(child => ({ ...child })))
  yield { path: address, raw, kind: 'directory' }
  for (const child of children) {
    const next = childPath(address, child.name)
    const filename = path.join(source, child.name)
    if (child.kind === 'directory') yield* bundledTree(filename, next)
    else {
      const raw = await readFile(filename, 'utf8')
      if (/^\/skill\/[^/]+\/SKILL\.md$/.test(next)) skillDefinition(next, raw)
      yield { path: next, raw, kind: 'file' }
    }
  }
}

export async function updateBundledSkills(root: string): Promise<void> {
  await changeResources(root, ['/skill'], async tx => {
    for (const name of bundledSkills) {
      const address = '/skill/' + name
      if (!await tx.exist(address)) await tx.declare(address, 'directory')
      for await (const entry of bundledTree(path.join(templates, 'skills', name), address)) {
        await tx.edit(entry.path, entry.raw)
      }
    }
  })
}

async function initialResources() {
  const entries: Array<{ path: string; raw: string; kind: 'directory' | 'file' }> = [
    { path: '/', kind: 'directory', raw: await readFile(path.join(templates, 'vfs', '.directory.md'), 'utf8') },
    { path: '/skill', kind: 'directory', raw: formatAttribute('', '/skill', 'children', bundledSkills.map(name => ({ name, kind: 'directory' }))) },
  ]
  let bytes = 0
  for (const name of bundledSkills) {
    for await (const entry of bundledTree(path.join(templates, 'skills', name), '/skill/' + name)) {
      if (entry.kind === 'file') {
        const size = Buffer.byteLength(entry.raw)
        bytes += size
        if (size > maxBytes(entry.path) || bytes > RESOURCE_BYTE_LIMITS.skillsTotal) throw new VfsError('INVALID_FORMAT', '应用 Skill 模板超过资源容量')
      }
      entries.push(entry)
    }
  }
  return entries
}

async function openProject(root: string): Promise<Vfs> {
  ready(root)
  const pool = assemble(root)
  await pool.initializeIfMissing(initialResources)
  await pool.read('/')
  return pool
}

export function getProjectVfs(root: string): Promise<Vfs> {
  let pool = projects.get(root)
  if (!pool) {
    pool = openProject(root).catch(error => {
      projects.delete(root)
      if (error instanceof VfsError) throw error
      logError('project.vfs.open', error, {})
      throw new VfsError('IO_ERROR', '无法初始化项目 VFS')
    })
    projects.set(root, pool)
  }
  return pool
}

export async function saveWorkspaceCopy(root: string, source: string, content: string, selectFile: (suggestedFile: string) => Promise<string | undefined>) {
  if (!isDocumentAddress(source) || !workspaceAreas.some(area => area === partitionOf(source))) throw new VfsError('INVALID_PATH', '文稿地址无效')
  validateManuscriptContent(content)
  const pool = await getProjectVfs(root)
  const target = await pool.chooseCopyTarget('/' + partitionOf(source), segments(source).at(-1)!.replace(/(?:\.md)?$/, '.md'), selectFile)
  if (!target) return { saved: false }
  if (target.kind === 'managed' && target.address === source) throw new VfsError('CONFLICT', '请选择与原文稿不同的另存位置', source)
  const raw = await pool.query(source, async tx => {
    if (!await tx.exist(source)) return content
    const entry = await tx.snapshot(source)
    if (entry.kind === 'directory') return content
    return formatContent(entry.raw, content)
  })
  if (target.kind === 'managed') {
    const destination = target.address
    const { changed } = await changeResources(root, [destination], async tx => {
      if (!await tx.exist(destination)) await tx.declare(destination, 'file')
      await tx.edit(destination, raw)
    })
    return { saved: true, changedAddress: changed ? destination : undefined }
  }
  const { filename } = target
  const stat = await lstat(filename).catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new VfsError('INVALID_PATH', '另存目标不是普通文件')
  await writeBinaryFileAtomic(filename, Buffer.from(raw))
  return { saved: true }
}

export async function releaseProjectVfs(root: string): Promise<void> {
  const pool = projects.get(root)
  if (!pool) return
  await (await pool).close()
  if (projects.get(root) === pool) projects.delete(root)
}

export async function drainProjectVfs(root?: string): Promise<void> {
  const pools = root ? [projects.get(root)] : [...projects.values()]
  await Promise.all(pools.map(async pool => { if (pool) await (await pool).drain() }))
}
