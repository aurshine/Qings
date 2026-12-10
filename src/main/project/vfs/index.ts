import { basename, dirname, isAbsolute, join } from 'node:path'
import { realpath } from 'node:fs/promises'
import { VfsError, type AttributeValue, type Change, type Child, type ReadResult, type ResourceKind, type Snapshot, type VfsOptions } from './contracts'
import { Resource, contentLines, replaceUnique } from './resource'
import { addressForSelectedFile, childPath, isWithinMount, loadText, nameKey, parentPath, PARTITIONS, removeUndeclaredResources, resourceFilename, segments, storedSize, validName, verifyWritable } from './storage'

export { VfsError, contentLines }
export { childPath, DIRECTORY_FILE, isWithinMount, parentPath, PARTITIONS, segments, validName, VFS_DIRECTORY } from './storage'
export type { Change, Child, Snapshot }

export function parseResourceText(raw: string) {
  const resource = new Resource(raw)
  return { ...resource.properties(), content: resource.content }
}

export function formatContent(raw: string, content: string): string {
  return new Resource(raw).withContent(content)
}

/** Compose a raw candidate or a read projection without opening a managed resource. */
export function formatAttribute(raw: string, path: string, key: string, value: AttributeValue): string {
  return new Resource(raw).withAttribute(key, value, path)
}

const NO_CHILDREN: ReadonlyMap<string, Child> = new Map()
type Entry = { resource: Resource; kind: ResourceKind; children: ReadonlyMap<string, Child> }
type TemplateEntry = { path: string; kind: ResourceKind; raw: string }
type Candidate = Entry & { change: Change }
type CopyTransform = (source: Snapshot, destination: string) => string
type QueryView = Pick<ResourceTransaction, 'exist' | 'snapshot' | 'walk' | 'peek'>
type Options = { signal?: AbortSignal; commit?: (changes: readonly Change[], view: QueryView, baseline: QueryView) => Promise<void> }

export interface ResourceTransaction {
  exist(path: string): Promise<boolean>
  snapshot(path: string, requireDirectory?: boolean): Promise<Snapshot>
  peek(path: string): Promise<Snapshot | null>
  storedFile(path: string, kind: ResourceKind): Promise<{ physicalPath: string; raw: string | null }>
  walk(path: string): AsyncIterable<Snapshot>
  usage(path: string): AsyncIterable<{ path: string; size: number }>
  edit(path: string, raw: string): Promise<void>
  writeRestored(path: string, raw: string): Promise<void>
  patch(path: string, oldText: string, newText: string): Promise<void>
  content(path: string, content: string): Promise<void>
  document(path: string, content: string, attributes: Record<string, AttributeValue>): Promise<void>
  attribute(path: string, key: string, value: AttributeValue): Promise<void>
  append(path: string, raw: string): Promise<void>
  declare(path: string, kind: ResourceKind, index?: number): Promise<void>
  delete(path: string): Promise<void>
  copy(from: string, to: string, transform?: CopyTransform): Promise<void>
  move(from: string, to: string, transform?: CopyTransform): Promise<void>
  order(path: string, names: readonly string[]): Promise<void>
}

export class Vfs {
  private tail: Promise<unknown> = Promise.resolve()
  private closing = false

  constructor(private readonly root: string, private readonly options: VfsOptions) {}

  initializeIfMissing(template: () => Promise<readonly TemplateEntry[]>): Promise<void> {
    return this.execute('/', 'mutation', {}, async session => {
      const filename = resourceFilename(this.root, '/', 'directory')
      if (await loadText(this.root, filename, '/', false, this.options.readLimit('/', 'directory')) !== null) return
      for (const entry of await template()) await session.seed(entry)
    })
  }

  exist(path: string): Promise<boolean> {
    return this.query(path, tx => tx.exist(path))
  }

  listDirectory(path: string): Promise<Child[]> {
    return this.execute(path, 'read', {}, session => session.listDirectory(path))
  }

  read(path: string, offset = 1, limit = 2000): Promise<ReadResult> {
    return this.query(path, async tx => {
      if (!Number.isSafeInteger(offset) || offset < 1 || !Number.isSafeInteger(limit) || limit === 0) {
        throw new VfsError('INVALID_FORMAT', 'offset 必须是正整数，limit 必须是非零整数', path)
      }
      const { kind, raw, content, diagnostics } = await tx.snapshot(path)
      if (kind === 'directory') return { path, kind, text: raw, pagination: null, diagnostics }
      const page: string[] = []
      let total = 0
      for (const line of contentLines(content)) {
        if (++total >= offset && (limit < 0 || page.length < limit)) page.push(line)
      }
      return {
        path, kind, text: raw.slice(0, raw.length - content.length) + page.join(''), diagnostics,
        pagination: { offset, limit, total, reached_end: offset - 1 + page.length >= total },
      }
    })
  }

  showInFileManager(path: string, show: (filename: string) => void): Promise<void> {
    return this.query(path, async tx => {
      const { kind } = await tx.snapshot(path)
      const filename = resourceFilename(this.root, path, kind)
      await verifyWritable(this.root, filename, path)
      show(kind === 'directory' ? dirname(filename) : filename)
    })
  }

  /** A native dialog can select a managed address or an external export destination. */
  async chooseCopyTarget(scope: string, suggestedName: string, select: (suggestedFile: string) => Promise<string | undefined>) {
    const selected = await select(resourceFilename(this.root, childPath(scope, suggestedName), 'file'))
    if (!selected) return null
    if (!isAbsolute(selected) || !basename(selected).endsWith('.md')) throw new VfsError('INVALID_PATH', '需要 Markdown 文件路径')
    const filename = join(await realpath(dirname(selected)), basename(selected))
    const address = addressForSelectedFile(this.root, scope, filename)
    return address === null ? { kind: 'external' as const, filename } : { kind: 'managed' as const, address }
  }

  query<T>(path: string, operation: (view: QueryView) => Promise<T>, signal?: AbortSignal): Promise<T> {
    return this.execute(path, 'read', { signal }, session => operation(session))
  }

  transaction<T>(path: string, operation: (tx: ResourceTransaction) => Promise<T>, options: Options = {}): Promise<T> {
    return this.execute(path, 'mutation', options, session => operation(session))
  }

  clearUndeclaredResources(beforeRemove?: () => void): Promise<number> {
    return this.execute('/', 'mutation', {}, session => session.clearUndeclaredResources(beforeRemove))
  }

  async drain(): Promise<void> {
    await this.tail
    this.options.checkReady()
  }

  async close(): Promise<void> {
    this.closing = true
    try {
      await this.drain()
    } catch (error) {
      this.closing = false
      throw error
    }
  }

  private execute<T>(path: string, phase: 'read' | 'mutation', options: Options, operation: (session: Session) => Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(new VfsError('CONFLICT', '资源池正在释放', path))
    const next = this.tail.then(async () => {
      // The candidate and its baseline share disk reads for this operation only.
      const entries = new Map<string, Entry>()
      const session = new Session(this.root, entries, this.options, options.signal)
      try {
        session.checkCancelled()
        this.options.checkReady()
        const result = await operation(session)
        session.checkCancelled()
        if (session.pending.size) {
          const changes = Array.from(session.pending.values(), item => item.change)
          if (options.commit) {
            const baseline = new Session(this.root, entries, this.options, options.signal)
            try { await options.commit(changes, session, baseline) }
            finally { baseline.finish() }
          } else {
            await this.options.commit(changes)
          }
        }
        return result
      } catch (error) {
        this.options.log(error, path, phase)
        if (error instanceof VfsError) throw error
        if (options.signal?.aborted) throw new VfsError('CANCELLED', '资源操作已取消', path)
        throw new VfsError('IO_ERROR', '资源操作失败，请查看应用日志', path)
      } finally {
        session.finish()
      }
    })
    this.tail = next.catch(() => {})
    return next
  }
}

class Session implements ResourceTransaction {
  readonly pending = new Map<string, Candidate>()
  private active = true

  constructor(
    private readonly root: string,
    private readonly entries: Map<string, Entry>,
    private readonly options: VfsOptions,
    private readonly signal?: AbortSignal,
  ) {}

  finish(): void { this.active = false }

  checkCancelled(): void {
    if (!this.active) throw new VfsError('CONFLICT', '资源操作已结束')
    if (this.signal?.aborted) throw new VfsError('CANCELLED', '资源操作已取消')
  }

  private async load(path: string, kind: ResourceKind, create = true): Promise<Entry> {
    this.checkCancelled()
    const candidate = this.pending.get(path)
    if (candidate) return candidate
    const cached = this.entries.get(path)
    if (cached?.kind === kind) return cached
    const file = resourceFilename(this.root, path, kind)
    const limit = this.options.readLimit(path, kind)
    const raw = await loadText(this.root, file, path, create && path !== '/', limit)
    if (raw === null && path === '/') throw new VfsError('INVALID_FORMAT', '项目根目录声明缺失', path)
    const entry = this.entry(path, kind, raw ?? '')
    if (raw !== null) this.entries.set(path, entry)
    return entry
  }

  private entry(path: string, kind: ResourceKind, raw: string): Entry {
    const resource = new Resource(raw)
    return { kind, resource, children: kind === 'directory' ? this.readChildren(path, resource) : NO_CHILDREN }
  }

  clearUndeclaredResources(beforeRemove?: () => void): Promise<number> {
    return removeUndeclaredResources(this.root, path => this.options.readLimit(path, 'directory'),
      (path, raw) => this.readChildren(path, new Resource(raw)), beforeRemove)
  }

  private readChildren(path: string, resource: Resource): ReadonlyMap<string, Child> {
    const { attributes, error } = resource.properties()
    if (error) throw new VfsError('INVALID_FORMAT', error, path)
    const children: unknown = Object.hasOwn(attributes, 'children') ? attributes.children : []
    if (!Array.isArray(children)) throw new VfsError('INVALID_FORMAT', 'children 必须为数组', path)
    const names = new Set<string>()
    const members = new Map<string, Child>()
    for (const child of children) {
      if (!child || typeof child !== 'object' || Object.keys(child).length !== 2 || typeof child.name !== 'string'
        || !validName(child.name)
        || (child.kind !== 'directory' && (child.kind !== 'file' || !child.name.endsWith('.md') || child.name === '.md'))) {
        throw new VfsError('INVALID_FORMAT', 'children 项必须包含有效的 name 和 kind', path)
      }
      const alias = nameKey(child.name)
      if (names.has(alias)) throw new VfsError('INVALID_FORMAT', 'children 含重名或名称别名', path)
      names.add(alias)
      this.options.validateChild(path, child)
      members.set(child.name, child)
    }
    if (path === '/' && (members.size !== PARTITIONS.length || PARTITIONS.some(name => members.get(name)?.kind !== 'directory'))) {
      throw new VfsError('INVALID_FORMAT', '根目录必须保留固定分区', path)
    }
    return members
  }

  private async kind(path: string, create = true): Promise<ResourceKind | undefined> {
    this.checkCancelled()
    let current = '/'
    let kind: ResourceKind = 'directory'
    for (const segment of segments(path)) {
      if (kind !== 'directory') return undefined
      const { children } = await this.load(current, kind, create)
      const child = children.get(segment)
      if (!child) return undefined
      kind = child.kind
      current = childPath(current, segment)
    }
    return kind
  }

  private async required(path: string, { creating = false, requireDirectory = false } = {}): Promise<Entry> {
    const kind = await this.kind(path, !creating)
    if (!kind) throw new VfsError('NOT_FOUND', '资源未声明', path)
    if (requireDirectory && kind !== 'directory') {
      throw new VfsError('INVALID_PATH', '目标是文件，预期为目录', path)
    }
    // A new declaration's existing disk text belongs to the commit baseline only.
    return creating ? this.entry(path, kind, '') : this.load(path, kind)
  }

  async exist(path: string): Promise<boolean> { return Boolean(await this.kind(path)) }

  async listDirectory(path: string): Promise<Child[]> {
    if (await this.kind(path, false) !== 'directory') return []
    const { children } = await this.load(path, 'directory', false)
    return Array.from(children.values(), child => ({ ...child }))
  }

  async snapshot(path: string, requireDirectory?: boolean): Promise<Snapshot> {
    return this.project(path, await this.required(path, { requireDirectory }))
  }

  async peek(path: string): Promise<Snapshot | null> {
    const kind = await this.kind(path, false)
    if (!kind) return null
    return this.project(path, await this.load(path, kind, false))
  }

  async storedFile(path: string, kind: ResourceKind) {
    this.checkCancelled()
    const physicalPath = resourceFilename(this.root, path, kind)
    const raw = await loadText(this.root, physicalPath, path, false, this.options.readLimit(path, kind))
    return { physicalPath, raw }
  }

  private project(path: string, { kind, resource, children }: Entry): Snapshot {
    const { attributes, error } = resource.properties()
    return {
      path, kind, raw: resource.raw, content: resource.content, attributes,
      children: Array.from(children.values(), child => ({ ...child })),
      diagnostics: error ? [{ path, message: error }] : [],
    }
  }

  async *walk(path: string): AsyncIterable<Snapshot> {
    const snapshot = await this.snapshot(path)
    yield snapshot
    for (const child of snapshot.children) yield* this.walk(childPath(path, child.name))
  }

  async *usage(path: string): AsyncIterable<{ path: string; size: number }> {
    const kind = await this.kind(path)
    if (!kind) return
    yield* this.measure(path, kind)
  }

  private async *measure(path: string, kind: ResourceKind): AsyncIterable<{ path: string; size: number }> {
    this.checkCancelled()
    const known = this.pending.get(path) ?? this.entries.get(path)
    if (kind === 'file') {
      yield { path, size: known ? Buffer.byteLength(known.resource.raw) : await storedSize(this.root, resourceFilename(this.root, path, kind), path) }
      return
    }
    const { resource, children } = known ?? await this.load(path, kind, false)
    if (resource.content) yield { path, size: Buffer.byteLength(resource.content) }
    for (const child of children.values()) {
      yield* this.measure(childPath(path, child.name), child.kind)
    }
  }

  async seed({ path, kind, raw }: TemplateEntry): Promise<void> {
    if (this.pending.has(path)) throw new VfsError('CONFLICT', '初始化资源重复', path)
    this.options.validateWrite(path, kind, raw)
    await this.stage(path, this.entry(path, kind, raw), true)
    if (this.pending.get(path)!.change.before !== null) throw new VfsError('CONFLICT', '初始化资源已经存在', path)
  }

  private async stage(path: string, entry: Entry, replacing = false): Promise<void> {
    const { kind, resource } = entry
    const filename = resourceFilename(this.root, path, kind)
    await verifyWritable(this.root, filename, path)
    const pending = this.pending.get(path)
    const before = replacing ? await loadText(this.root, filename, path, false)
      : pending ? pending.change.before : (await this.load(path, kind)).resource.raw
    if (before === resource.raw && !replacing) this.pending.delete(path)
    else this.pending.set(path, { ...entry, change: { path, kind, physicalPath: filename, before, after: resource.raw } })
  }

  private async change(path: string, edit: (resource: Resource) => string, creating = false): Promise<void> {
    const { kind, resource, children } = await this.required(path, { creating })
    const raw = edit(resource)
    if (typeof raw !== 'string' || Buffer.from(raw).toString('utf8') !== raw) {
      throw new VfsError('INVALID_FORMAT', '资源需要有效的 UTF-8 文本', path)
    }
    const candidate = this.entry(path, kind, raw)
    if (kind === 'directory') {
      const nextChildren = new Map(Array.from(candidate.children.values(), child => [nameKey(child.name), child]))
      for (const child of children.values()) {
        const next = nextChildren.get(nameKey(child.name))
        if (next && (next.kind !== child.kind || next.name !== child.name)) {
          throw new VfsError('INVALID_FORMAT', '不能直接替换已声明名称的类型或拼写', path)
        }
      }
    }
    this.options.validateWrite(path, kind, raw)
    await this.stage(path, candidate, creating)
  }

  edit(path: string, raw: string): Promise<void> { return this.change(path, () => raw) }
  writeRestored(path: string, raw: string): Promise<void> { return this.change(path, () => raw, true) }
  append(path: string, raw: string): Promise<void> { return this.change(path, current => current.raw + raw) }
  patch(path: string, oldText: string, newText: string): Promise<void> {
    return this.change(path, current => replaceUnique(current.raw, oldText, newText, path))
  }
  content(path: string, content: string): Promise<void> {
    return this.change(path, current => current.withContent(content))
  }

  document(path: string, content: string, attributes: Record<string, AttributeValue>): Promise<void> {
    return this.change(path, current => {
      for (const [key, value] of Object.entries(attributes)) {
        current = new Resource(current.withAttribute(key, value, path))
      }
      return current.withContent(content)
    })
  }
  attribute(path: string, key: string, value: AttributeValue): Promise<void> {
    if (value === undefined) throw new VfsError('INVALID_FORMAT', '属性值不能为 undefined', path)
    return this.change(path, current => current.withAttribute(key, value, path))
  }
  async declare(path: string, kind: ResourceKind, index?: number): Promise<void> {
    const name = segments(path).at(-1)
    if (!name || await this.exist(path)) throw new VfsError('CONFLICT', '目标已声明', path)
    const parent = parentPath(path)
    const directory = await this.snapshot(parent)
    if (directory.kind !== 'directory') throw new VfsError('INVALID_FORMAT', '父资源必须为目录', parent)
    const children = [...directory.children]
    if (index !== undefined && (!Number.isSafeInteger(index) || index < 0 || index > children.length)) {
      throw new VfsError('INVALID_FORMAT', '位置超出目录范围', parent)
    }
    children.splice(index ?? children.length, 0, { name, kind })
    await this.attribute(parent, 'children', children.map(child => ({ ...child })))
  }

  async delete(path: string): Promise<void> {
    if (path === '/') throw new VfsError('UNSUPPORTED', '不能撤销虚拟根', path)
    if (!await this.exist(path)) throw new VfsError('NOT_FOUND', '资源未声明', path)
    const parent = parentPath(path)
    const directory = await this.snapshot(parent)
    await this.attribute(parent, 'children', directory.children.filter(child => childPath(parent, child.name) !== path).map(child => ({ ...child })))
  }

  copy(from: string, to: string, transform?: CopyTransform): Promise<void> {
    return this.copyOrMove(from, to, 'copy', transform)
  }

  move(from: string, to: string, transform?: CopyTransform): Promise<void> {
    return this.copyOrMove(from, to, 'move', transform)
  }

  private async copyOrMove(from: string, to: string, operation: 'copy' | 'move', transform?: CopyTransform): Promise<void> {
    const sourceParts = segments(from)
    const targetParts = segments(to)
    if (sourceParts.length < 2 || targetParts.length < 2 || sourceParts[0] !== targetParts[0]
      || (from !== to && (isWithinMount(to, from) || isWithinMount(from, to)))) {
      throw new VfsError('UNSUPPORTED', '复制或移动需要同分区、不重叠的资源地址', from)
    }
    if (await this.exist(to)) throw new VfsError('CONFLICT', '目标已声明', to)
    const source = await this.snapshot(from)
    const parent = parentPath(from)
    const index = operation === 'move' && parent === parentPath(to)
      ? (await this.listDirectory(parent)).findIndex(child => child.name === sourceParts.at(-1))
      : undefined
    await this.declare(to, source.kind, index)
    await this.copySnapshot(source, to, transform)
    if (operation === 'move') await this.delete(from)
  }

  private async copySnapshot(source: Snapshot, to: string, transform?: CopyTransform): Promise<void> {
    await this.change(to, () => transform ? transform(source, to) : source.raw, true)
    for (const child of source.children) {
      await this.copySnapshot(await this.snapshot(childPath(source.path, child.name)), childPath(to, child.name), transform)
    }
  }

  async order(path: string, names: readonly string[]): Promise<void> {
    const directory = await this.snapshot(path)
    const children = new Map(directory.children.map(child => [child.name, child]))
    if (directory.kind !== 'directory' || names.length !== children.size || new Set(names).size !== names.length || names.some(name => !children.has(name))) {
      throw new VfsError('INVALID_FORMAT', '排序必须包含目录内的全部直接成员', path)
    }
    await this.attribute(path, 'children', names.map(name => ({ ...children.get(name)! })))
  }
}
