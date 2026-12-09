import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import writeFileAtomic from 'write-file-atomic'
import { replaceResourceFileSync } from '../desktop/replace-resource-file'
import { sha256Hex } from '../desktop/content-hash'
import { Type } from 'typebox'
import { parseSchema } from '../../shared/pi-schema'
import { resolveProjectPath, ProjectPathError } from './project-path-guard'
import { isTurnChangeRecordAddress } from './turn-change-path'
import { DIRECTORY_FILE, PARTITIONS, validName, VFS_DIRECTORY } from './vfs'

export interface ProjectFileCommit { path: string; before: string | null; after: string | null; checkOnly?: true }

export type ProjectCommitResult = { status: 'committed' } | { status: 'unchanged' } | {
  status: 'conflict' | 'invalid' | 'missing' | 'failed' | 'pending' | 'rolled_back'; operationId?: string; committedPaths: string[]; message: string
}
export class ProjectCommitError extends Error {
  constructor(public readonly result: Exclude<ProjectCommitResult, { status: 'committed' | 'unchanged' }>) {
    super(result.message)
    this.name = 'ProjectCommitError'
  }
}
const queues = new Map<string, Promise<unknown>>()
const refSchema = Type.Union([Type.String({ pattern: '^[a-f0-9]{64}$' }), Type.Null()])
const journalSchema = Type.Object({
  schemaVersion: Type.Literal(3), id: Type.String({ pattern: '^[a-f0-9-]{36}$' }), direction: Type.Union([Type.Literal('forward'), Type.Literal('rollback')]),
  files: Type.Array(Type.Object({ path: Type.String({ minLength: 1 }), before: refSchema, after: refSchema }, { additionalProperties: false }), { minItems: 1 }),
}, { additionalProperties: false })
type Journal = ReturnType<typeof parseJournal>
function parseJournal(raw: unknown) { return parseSchema(journalSchema, raw) }
function canonicalRoot(root: string): string {
  return resolveProjectPath(root, root, { allowRoot: true, expect: 'directory' })
}
function internal(root: string, relative: string, directory = false): string {
  return resolveProjectPath(root, `commits/${relative}`, { mustExist: false, allowMissingParents: true, expect: directory ? 'directory' : 'file' })
}
function target(root: string, relative: string, recovering = false): string {
  if (relative.startsWith('vfs:')) {
    const virtualStorage = relative.slice('vfs:'.length)
    const parts = virtualStorage.split('/')
    const [directory, ...parents] = parts
    const leaf = parents.pop()
    if (directory !== VFS_DIRECTORY || !leaf || (parents.length && !PARTITIONS.some(name => name === parents[0]))
      || !parents.every(validName) || (leaf !== DIRECTORY_FILE && (!parents.length || !leaf.endsWith('.md') || !validName(leaf)))) {
      throw new ProjectPathError('非法 VFS 提交目标')
    }
    const file = resolveProjectPath(root, virtualStorage, { mustExist: false, allowMissingParents: true, expect: 'file' })
    if (fs.existsSync(file) && (fs.realpathSync.native(file) !== path.join(fs.realpathSync.native(root), ...parts) || (!recovering && fs.lstatSync(file).nlink !== 1))) throw new Error('VFS 提交存在不安全的实际路径')
    return file
  }
  if (!isTurnChangeRecordAddress(relative)) throw new ProjectPathError('提交路径不属于已接入的资源领域')
  return resolveProjectPath(root, relative, { mustExist: false, allowMissingParents: true, expect: 'file' })
}
function read(root: string, relative: string): string | null {
  const file = target(root, relative)
  return fs.existsSync(file) ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file)) : null
}
function write(root: string, relative: string, text: string | null, operationId: string): void {
  const file = target(root, relative)
  if (text === null) { if (fs.existsSync(file)) fs.unlinkSync(file); return }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (fs.existsSync(file)) replaceResourceFileSync(file, text)
  else {
    // An exclusive publication must never replace a concurrently created author file.
    const temporary = file + '.qings-' + operationId + '.tmp'
    try {
      writeFileAtomic.sync(temporary, text, { encoding: 'utf8', fsync: true })
      fs.linkSync(temporary, file)
    } finally {
      try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary) }
      catch { /* A leftover temporary file must not obscure publication's actual result. */ }
    }
  }
}
function pending(root: string): string[] {
  const directory = internal(root, 'pending', true)
  return fs.existsSync(directory) ? fs.readdirSync(directory).sort().filter(name => !/^[a-f0-9-]{36}\.json\.\d+$/.test(name)).map(name => {
    if (!/^[a-f0-9-]{36}\.json$/.test(name)) throw new Error('非法提交日志名称')
    return internal(root, `pending/${name}`)
  }) : []
}
/** Queries never repair author data. Activation/recovery must clear this barrier first. */
export function assertProjectCommitsReady(root: string | null): void {
  if (root && pending(root).length) throw new ProjectCommitError({ status: 'pending', committedPaths: [], message: '项目存在待恢复提交，请重新打开项目完成恢复' })
}
export function withProjectCommitQueue<T>(root: string, operation: () => T | Promise<T>): Promise<T> {
  const key = canonicalRoot(root)
  const previous = queues.get(key) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(operation)
  queues.set(key, next)
  void next.finally(() => { if (queues.get(key) === next) queues.delete(key) }).catch(() => {})
  return next
}

export async function waitForProjectCommitQueue(root: string): Promise<void> {
  await queues.get(canonicalRoot(root))
}
function putObject(root: string, operationId: string, text: string | null): string | null {
  if (text === null) return null
  const hash = sha256Hex(text)
  const file = internal(root, `objects/${operationId}/${hash}`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (!fs.existsSync(file)) writeFileAtomic.sync(file, text, { encoding: 'utf8', fsync: true })
  if (sha256Hex(fs.readFileSync(file, 'utf8')) !== hash) throw new Error('提交对象校验失败')
  return hash
}
function object(root: string, operationId: string, hash: string | null): string | null {
  if (hash === null) return null
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(internal(root, `objects/${operationId}/${hash}`)))
  if (sha256Hex(text) !== hash) throw new Error('提交对象校验失败')
  return text
}
function clean(root: string, file: string, journal: Journal): void {
  // Objects belong to this single pending operation.
  fs.unlinkSync(file)
  for (const hash of new Set(journal.files.flatMap(entry => [entry.before, entry.after]).filter((value): value is string => value !== null))) {
    try {
      const objectPath = internal(root, `objects/${journal.id}/${hash}`)
      if (fs.existsSync(objectPath)) fs.unlinkSync(objectPath)
    }
    catch { /* Unreferenced object cleanup cannot turn a durable commit into failure. */ }
  }
  try { fs.rmdirSync(internal(root, `objects/${journal.id}`, true)) }
  catch { /* Orphaned preparation files are removed by explicit initialization. */ }
}
function discardTemporaryStorage(root: string): void {
  // No pending intent remains. Only transaction-owned preparation artifacts may be removed.
  const pendingDirectory = internal(root, 'pending', true)
  if (fs.existsSync(pendingDirectory)) for (const name of fs.readdirSync(pendingDirectory)) {
    if (!/^[a-f0-9-]{36}\.json\.\d+$/.test(name)) throw new Error('非法提交日志名称')
    fs.unlinkSync(internal(root, `pending/${name}`))
  }
  const objectsDirectory = internal(root, 'objects', true)
  if (fs.existsSync(objectsDirectory)) for (const operationId of fs.readdirSync(objectsDirectory)) {
    if (!/^[a-f0-9-]{36}$/.test(operationId)) throw new Error('非法提交对象目录')
    const directory = internal(root, `objects/${operationId}`, true)
    for (const name of fs.readdirSync(directory)) {
      if (!/^[a-f0-9]{64}(\.\d+)?$/.test(name)) throw new Error('非法提交对象名称')
      fs.unlinkSync(internal(root, `objects/${operationId}/${name}`))
    }
    fs.rmdirSync(directory)
  }
}
function recover(root: string): void {
  for (const file of pending(root)) {
    const journal = parseJournal(JSON.parse(fs.readFileSync(file, 'utf8')))
    if (path.basename(file) !== `${journal.id}.json` || new Set(journal.files.map(entry => entry.path)).size !== journal.files.length) throw new Error('提交日志身份或路径重复')
    const plan = journal.files.map(entry => ({ path: entry.path, before: object(root, journal.id, entry.before), after: object(root, journal.id, entry.after) }))
    // A crash between exclusive publication and unlink can leave the two exact links.
    for (const entry of plan) {
      const file = target(root, entry.path, true)
      if (entry.before !== null) continue
      const temporary = resolveProjectPath(root, file + '.qings-' + journal.id + '.tmp', { expect: 'file', mustExist: false, allowMissingParents: true })
      if (!fs.existsSync(temporary)) continue
      if (fs.existsSync(file)) {
        const source = fs.statSync(temporary), destination = fs.statSync(file)
        if (source.dev !== destination.dev || source.ino !== destination.ino) continue
      }
      if (new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(temporary)) === entry.after) fs.unlinkSync(temporary)
    }
    const current = plan.map(entry => read(root, entry.path))
    const committedPaths = plan.filter((entry, i) => current[i] === entry.after && entry.before !== entry.after).map(entry => entry.path)
    if (plan.some((entry, i) => current[i] !== entry.before && current[i] !== entry.after)) {
      throw new ProjectCommitError({ status: 'conflict', operationId: journal.id, committedPaths, message: '待恢复提交与磁盘内容冲突，已保留日志和外部修改' })
    }
    if (journal.direction === 'rollback') {
      rollback(root, plan, journal.id)
    } else if (committedPaths.length) {
      for (const entry of plan) {
        // Recheck immediately before each replacement; the process queue is not an OS-wide lock.
        const disk = read(root, entry.path)
        if (disk === entry.after) continue
        if (disk !== entry.before) throw new ProjectCommitError({ status: 'conflict', operationId: journal.id, committedPaths, message: '恢复期间资源已被外部修改' })
        write(root, entry.path, entry.after, journal.id)
      }
    }
    clean(root, file, journal)
  }
  discardTemporaryStorage(root)
}
/** Only this operation is reversed. Every target is checked before any restoration; external edits survive. */
function rollback(root: string, plan: ProjectFileCommit[], operationId: string): void {
  for (const entry of plan) {
    const disk = read(root, entry.path)
    if (disk !== entry.before && disk !== entry.after) throw new Error('局部恢复与外部修改冲突，已保留日志和资源')
  }
  for (const entry of [...plan].reverse()) {
    const disk = read(root, entry.path)
    if (disk === entry.before) continue
    if (disk !== entry.after) throw new Error('局部恢复期间资源已被外部修改')
    write(root, entry.path, entry.before, operationId)
  }
}
/** Explicit activation/recovery barrier, independent for each project. */
export function initializeProjectCommits(root: string): Promise<void> {
  return withProjectCommitQueue(root, () => {
    try { recover(root) }
    catch (error) {
      if (error instanceof ProjectCommitError) throw error
      throw new ProjectCommitError({ status: error instanceof ProjectPathError ? 'invalid' : 'pending', committedPaths: [], message: `项目提交恢复失败：${error instanceof Error ? error.message : String(error)}` })
    }
  })
}
/** Baselines include unchanged files: they remain read assertions during recovery. */
function validatePlanBaseline(root: string, plan: ProjectFileCommit[]): boolean {
  if (new Set(plan.map(entry => entry.path)).size !== plan.length) throw new Error('提交路径重复')
  for (const entry of plan) {
    const disk = read(root, entry.path)
    if (disk !== entry.before) return false
  }
  return true
}

function buildCommitJournal(root: string, operationId: string, plan: ProjectFileCommit[]): Journal {
  return {
    schemaVersion: 3,
    id: operationId,
    direction: 'forward',
    files: plan.map(entry => ({
      path: entry.path,
      before: putObject(root, operationId, entry.before),
      after: putObject(root, operationId, entry.after)
    })),
  }
}

function publishPlan(root: string, changed: ProjectFileCommit[], committedPaths: string[], operationId: string): void {
  for (const entry of changed) {
    if (read(root, entry.path) !== entry.before) throw new ProjectCommitError({ status: 'conflict', committedPaths, message: '文稿已被外部修改，请先处理冲突' })
    write(root, entry.path, entry.after, operationId)
    committedPaths.push(entry.path)
  }
}

function commitFailure(root: string, error: unknown, journal: Journal | undefined, journalPath: string | undefined, committedPaths: string[]): ProjectCommitResult {
  const hasPending = !!journalPath && fs.existsSync(journalPath)
  if (error instanceof ProjectCommitError && !hasPending) return error.result
  const code = (error as NodeJS.ErrnoException).code
  const invalid = error instanceof ProjectPathError || code === 'ERR_ENCODING_INVALID_ENCODED_DATA' ||
    (error instanceof Error && error.name === 'SchemaValidationError')
  const status = hasPending ? 'pending' : invalid ? 'invalid' : code === 'ENOENT' ? 'missing' : 'failed'
  if (hasPending && journal?.direction === 'rollback') {
    committedPaths.length = 0
    for (const entry of journal.files) {
      try {
        if (entry.before !== entry.after && read(root, entry.path) === object(root, journal.id, entry.after)) committedPaths.push(entry.path)
      } catch { /* Preserve recovery evidence when a target cannot be read. */ }
    }
  }
  return { status, operationId: hasPending ? journal?.id : undefined, committedPaths, message: `${hasPending ? '提交尚待恢复，请重新打开项目完成恢复' : '提交失败'}：${error instanceof Error ? error.message : String(error)}` }
}

/** Same queue, object store, intent, recovery and result for structure and content. */
export function commitProjectPlan(root: string, plan: ProjectFileCommit[]): Promise<ProjectCommitResult> {
  return withProjectCommitQueue(root, () => {
    let journal: Journal | undefined
    let journalPath: string | undefined
    const committedPaths: string[] = []
    const operationId = randomUUID()
    try {
      assertProjectCommitsReady(root)
      if (!validatePlanBaseline(root, plan)) return { status: 'conflict', committedPaths, message: '资源已被外部修改' }
      const writes = plan.filter(entry => !entry.checkOnly && (entry.before !== entry.after || entry.path.startsWith('vfs:')))
      if (!writes.length) return { status: 'unchanged' }
      if (writes.length > 1) {
        journal = buildCommitJournal(root, operationId, plan)
        journalPath = internal(root, 'pending/' + operationId + '.json')
        fs.mkdirSync(path.dirname(journalPath), { recursive: true })
        writeFileAtomic.sync(journalPath, JSON.stringify(journal), { encoding: 'utf8', fsync: true })
      }
      try {
        publishPlan(root, writes, committedPaths, operationId)
        if (journal && plan.some(entry => read(root, entry.path) !== entry.after)) throw new Error('提交后资源与计划不一致')
      } catch (error) {
        if (!journal || !journalPath) throw error
        journal.direction = 'rollback'
        writeFileAtomic.sync(journalPath, JSON.stringify(journal), { encoding: 'utf8', fsync: true })
        rollback(root, plan, operationId)
        clean(root, journalPath, journal)
        return { status: 'rolled_back', operationId, committedPaths: [], message: '共同提交失败，已恢复原资源' }
      }
      if (journal && journalPath) clean(root, journalPath, journal)
      return { status: 'committed' }
    } catch (error) {
      return commitFailure(root, error, journal, journalPath, committedPaths)
    }
  })
}
