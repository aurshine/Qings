import { basename, dirname, isAbsolute, join } from 'node:path'
import { realpath } from 'node:fs/promises'
import { VfsError, type AttributeValue, type Change, type Child, type Diagnostic, type MountHooks, type MutationResult, type ReadResult, type ResourceKind, type Snapshot, type VfsOptions } from './contracts'
import { Resource, contentLines, replaceUnique } from './resource'
import { Mounts, childPath, isWithinMount, loadText, nameKey, parentPath, segments, storedSize, validName, verifyWritable } from './storage'

export { VfsError, contentLines }
export { childPath, DIRECTORY_FILE, isWithinMount, parentPath, segments, validName } from './storage'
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

const POOL_TARGET = 100
type Entry = { resource: Resource; kind: ResourceKind }
type TemplateEntry = { path: string; kind: ResourceKind; raw: string }
type Candidate = { kind: ResourceKind; resource: Resource; change: Change }
type CopyTransform = (source: Snapshot, destination: string) => string
type QueryView = Pick<ResourceTransaction, 'exist' | 'snapshot' | 'walk' | 'peek'>
type Options = { signal?: AbortSignal; commit?: (changes: readonly Change[], view: QueryView, baseline: QueryView) => Promise<void> }

export interface ResourceTransaction {
  exist(path: string): Promise<boolean>
  snapshot(path: string): Promise<Snapshot>
  peek(path: string): Promise<Snapshot | null>
  storedFile(path: string, kind: ResourceKind): Promise<{ physicalPath: string; raw: string | null }>
  walk(path: string): AsyncIterable<Snapshot>
  usage(path: string): AsyncIterable<{ path: string; size: number }>
  edit(path: string, raw: string): Promise<void>
  writeRestored(path: string, raw: string): Promise<void>
  patch(path: string, oldText: string, newText: string): Promise<void>
  content(path: string, content: string, expectedRaw?: string): Promise<void>
  document(path: string, content: string, attributes: Record<string, AttributeValue>): Promise<void>
  attribute(path: string, key: string, value: AttributeValue): Promise<void>
  removeAttribute(path: string, key: string): Promise<void>
  append(path: string, raw: string): Promise<void>
  declare(path: string, kind: ResourceKind, index?: number): Promise<void>
  delete(path: string): Promise<void>
  copy(from: string, to: string, transform?: CopyTransform): Promise<void>
  move(from: string, to: string, transform?: CopyTransform): Promise<void>
  order(path: string, names: readonly string[]): Promise<void>
}

export class Vfs {
  private readonly mounts: Mounts
  private readonly entries = new Map<string, Entry>()
  private tail: Promise<unknown> = Promise.resolve()
  private closing = false

  constructor(private readonly root: string, private readonly options: VfsOptions) {
    this.mounts = new Mounts(root)
  }

  mount(path: string, directory: string): MountHooks { return this.mounts.mount(path, directory) }

  initializeIfMissing(template: () => Promise<readonly TemplateEntry[]>): Promise<void> {
    return this.execute('/', 'mutation', {}, async session => {
      const { filename } = this.mounts.locate('/', 'directory')
      if (await loadText(this.root, filename, '/', false, this.options.readLimit?.('/', 'directory')) !== null) return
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

  edit(path: string, raw: string): Promise<MutationResult>
  edit(path: string, oldText: string, newText: string): Promise<MutationResult>
  edit(path: string, first: string, ...rest: [string] | []): Promise<MutationResult> {
    return this.mutate(path, tx => rest.length ? tx.patch(path, first, rest[0]) : tx.edit(path, first))
  }

  attribute(path: string, key: string, value: AttributeValue): Promise<MutationResult> {
    return this.mutate(path, tx => tx.attribute(path, key, value))
  }

  removeAttribute(path: string, key: string): Promise<MutationResult> {
    return this.mutate(path, tx => tx.removeAttribute(path, key))
  }

  delete(path: string): Promise<MutationResult> { return this.mutate(path, tx => tx.delete(path)) }

  copy(from: string, to: string, transform?: CopyTransform): Promise<MutationResult> {
    return this.mutate(to, tx => tx.copy(from, to, transform))
  }

  move(from: string, to: string, transform?: CopyTransform): Promise<MutationResult> {
    return this.mutate(from, tx => tx.move(from, to, transform))
  }

  showInFileManager(path: string, show: (filename: string) => void): Promise<void> {
    return this.query(path, async tx => {
      const { kind } = await tx.snapshot(path)
      const { filename } = this.mounts.locate(path, kind)
      await verifyWritable(this.root, filename, path)
      show(kind === 'directory' ? dirname(filename) : filename)
    })
  }

  /** A native dialog can select a managed address or an external export destination. */
  async chooseCopyTarget(scope: string, suggestedName: string, select: (suggestedFile: string) => Promise<string | undefined>) {
    const selected = await select(this.mounts.locate(childPath(scope, suggestedName), 'file').filename)
    if (!selected) return null
    if (!isAbsolute(selected) || !basename(selected).endsWith('.md')) throw new VfsError('INVALID_PATH', '需要 Markdown 文件路径')
    const filename = join(await realpath(dirname(selected)), basename(selected))
    const address = this.mounts.addressForSelectedFile(scope, filename)
    return address === null ? { kind: 'external' as const, filename } : { kind: 'managed' as const, address }
  }

  store(path: string): Promise<MutationResult> {
    return this.execute(path, 'mutation', {}, async session => {
      const entry = await session.required(path)
      await session.stage(path, entry.kind, entry.resource, true)
      return { path, diagnostics: session.diagnostics }
    })
  }

  query<T>(path: string, operation: (view: QueryView) => Promise<T>, signal?: AbortSignal): Promise<T> {
    return this.execute(path, 'read', { signal }, session => operation(session))
  }

  transaction<T>(path: string, operation: (tx: ResourceTransaction) => Promise<T>, options: Options = {}): Promise<T> {
    return this.execute(path, 'mutation', options, session => operation(session))
  }

  mutate(path: string, operation: (tx: ResourceTransaction) => Promise<void>, options: Options = {}): Promise<MutationResult> {
    return this.execute(path, 'mutation', options, async session => {
      await operation(session)
      return { path, diagnostics: session.diagnostics }
    })
  }

  async drain(): Promise<void> {
    await this.tail
    this.options.checkReady?.()
  }

  async close(): Promise<void> {
    this.closing = true
    try {
      await this.drain()
      this.entries.clear()
    } catch (error) {
      this.closing = false
      throw error
    }
  }

  private execute<T>(path: string, phase: 'read' | 'mutation', options: Options, operation: (session: Session) => Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(new VfsError('CONFLICT', '资源池正在释放', path))
    const next = this.tail.then(async () => {
      const session = new Session(this.root, this.mounts, this.entries, this.options, options.signal)
      try {
        session.checkCancelled()
        this.options.checkReady?.()
        const result = await operation(session)
        session.checkCancelled()
        if (session.pending.size) {
          const changes = Array.from(session.pending.values(), item => item.change)
          if (options.commit) {
            const baseline = new Session(this.root, this.mounts, this.entries, this.options, options.signal)
            try { await options.commit(changes, session, baseline) }
            finally { baseline.finish() }
          } else {
            await this.options.commit(changes)
          }
          for (const [address, item] of session.pending) this.entries.set(address, { kind: item.kind, resource: item.resource })
          for (const address of session.detached) {
            for (const key of this.entries.keys()) {
              if (isWithinMount(key, address)) this.entries.delete(key)
            }
          }
        }
        return result
      } catch (error) {
        this.options.log?.(error, path, phase)
        if (error instanceof VfsError) throw error
        if (options.signal?.aborted) throw new VfsError('CANCELLED', '资源操作已取消', path)
        throw new VfsError('IO_ERROR', '资源操作失败，请查看应用日志', path)
      } finally {
        session.finish()
        while (this.entries.size > POOL_TARGET) this.entries.delete(this.entries.keys().next().value!)
      }
    })
    this.tail = next.catch(() => {})
    return next
  }
}

class Session implements ResourceTransaction {
  readonly pending = new Map<string, Candidate>()
  readonly detached = new Set<string>()
  readonly diagnostics: Diagnostic[] = []
  private active = true

  constructor(
    private readonly root: string,
    private readonly mounts: Mounts,
    private readonly cache: Map<string, Entry>,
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
    const cached = this.cache.get(path)
    if (cached && cached.kind === kind) {
      this.cache.delete(path)
      this.cache.set(path, cached)
      return cached
    }
    const file = this.mounts.locate(path, kind).filename
    const limit = this.options.readLimit?.(path, kind)
    const raw = create ? await loadText(this.root, file, path, true, limit) : await loadText(this.root, file, path, false, limit)
    const resource = new Resource(raw ?? '')
    if (kind === 'directory') this.children(path, resource)
    const entry = { kind, resource }
    if (raw !== null) this.cache.set(path, entry)
    return entry
  }

  private children(path: string, resource: Resource): Child[] {
    const { attributes, error } = resource.properties()
    if (error) throw new VfsError('INVALID_FORMAT', error, path)
    const children: unknown = Object.hasOwn(attributes, 'children') ? attributes.children : []
    if (!Array.isArray(children)) throw new VfsError('INVALID_FORMAT', 'children 必须为数组', path)
    const names = new Set<string>()
    for (const child of children) {
      if (!child || typeof child !== 'object' || Object.keys(child).length !== 2 || typeof child.name !== 'string'
        || !validName(child.name) || this.options.excludedName?.(child.name)
        || (child.kind !== 'directory' && (child.kind !== 'file' || !child.name.endsWith('.md') || child.name === '.md'))) {
        throw new VfsError('INVALID_FORMAT', 'children 项必须包含有效的 name 和 kind', path)
      }
      const alias = nameKey(child.name)
      if (names.has(alias)) throw new VfsError('INVALID_FORMAT', 'children 含重名或名称别名', path)
      names.add(alias)
      this.options.validateChild?.(path, child)
    }
    if (path === '/' && this.options.fixedRoots) {
      if (children.length !== this.options.fixedRoots.length || this.options.fixedRoots.some(name => !children.some(child => child.name === name && child.kind === 'directory'))) {
        throw new VfsError('INVALID_FORMAT', '根目录必须保留固定挂载', path)
      }
    }
    return children as Child[]
  }

  private async kind(path: string, create = true): Promise<ResourceKind | undefined> {
    this.checkCancelled()
    let current = '/'
    let kind: ResourceKind = 'directory'
    for (const segment of segments(path)) {
      if (kind !== 'directory') return undefined
      const { resource } = await this.load(current, kind, create)
      const child = this.children(current, resource).find(item => item.name === segment)
      if (!child) return undefined
      kind = child.kind
      current = childPath(current, segment)
    }
    return kind
  }

  async required(path: string, creating = false): Promise<Entry> {
    const kind = await this.kind(path, !creating)
    if (!kind) throw new VfsError('NOT_FOUND', '资源未声明', path)
    // A new declaration's existing disk text belongs to the commit baseline only.
    return creating ? { kind, resource: new Resource('') } : this.load(path, kind)
  }

  async exist(path: string): Promise<boolean> { return Boolean(await this.kind(path)) }

  async listDirectory(path: string): Promise<Child[]> {
    if (await this.kind(path, false) !== 'directory') return []
    const { resource } = await this.load(path, 'directory', false)
    return this.children(path, resource).map(child => ({ ...child }))
  }

  private async after(path: string, phase: 'after_read' | 'after_edit', operation: () => void | Promise<void>) {
    try { await operation() }
    catch (error) { this.options.log?.(error, path, phase) }
  }

  async snapshot(path: string): Promise<Snapshot> {
    const { kind, resource } = await this.required(path)
    const hooks = this.mounts.locate(path, kind).hooks
    for (const hook of hooks) await hook.prepare_read_hook?.(path, resource.raw)
    const snapshot = this.project(path, kind, resource)
    for (const hook of hooks) await this.after(path, 'after_read', () => hook.after_read_hook?.(path, resource.raw))
    return snapshot
  }

  async peek(path: string): Promise<Snapshot | null> {
    const kind = await this.kind(path, false)
    if (!kind) return null
    return this.project(path, kind, (await this.load(path, kind, false)).resource)
  }

  async storedFile(path: string, kind: ResourceKind) {
    this.checkCancelled()
    const physicalPath = this.mounts.locate(path, kind).filename
    const raw = await loadText(this.root, physicalPath, path, false, this.options.readLimit?.(path, kind))
    return { physicalPath, raw }
  }

  private project(path: string, kind: ResourceKind, resource: Resource): Snapshot {
    const { attributes, error } = resource.properties()
    return {
      path, kind, raw: resource.raw, content: resource.content, attributes,
      children: kind === 'directory' ? this.children(path, resource) : [],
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
    const known = this.pending.get(path) ?? this.cache.get(path)
    const filename = this.mounts.locate(path, kind).filename
    if (kind === 'file') {
      yield { path, size: known ? Buffer.byteLength(known.resource.raw) : await storedSize(this.root, filename, path) }
      return
    }
    const raw = known?.resource.raw ?? await loadText(this.root, filename, path, false, this.options.readLimit?.(path, kind))
    if (raw === null) return
    const resource = known?.resource ?? new Resource(raw)
    if (resource.content) yield { path, size: Buffer.byteLength(resource.content) }
    for (const child of this.children(path, resource)) {
      yield* this.measure(childPath(path, child.name), child.kind)
    }
  }

  async seed({ path, kind, raw }: TemplateEntry): Promise<void> {
    if (this.pending.has(path)) throw new VfsError('CONFLICT', '初始化资源重复', path)
    const resource = new Resource(raw)
    if (kind === 'directory') this.children(path, resource)
    await this.stage(path, kind, resource, true)
    if (this.pending.get(path)!.change.before !== null) throw new VfsError('CONFLICT', '初始化资源已经存在', path)
  }

  async stage(path: string, kind: ResourceKind, resource: Resource, force = false): Promise<void> {
    const filename = this.mounts.locate(path, kind).filename
    await verifyWritable(this.root, filename, path)
    const pending = this.pending.get(path)
    const before = force ? await loadText(this.root, filename, path, false)
      : pending ? pending.change.before : (await this.load(path, kind)).resource.raw
    if (before === resource.raw && !force) this.pending.delete(path)
    else this.pending.set(path, { kind, resource, change: { path, kind, physicalPath: filename, before, after: resource.raw } })
  }

  private async change(path: string, edit: (resource: Resource) => string, creating = false): Promise<void> {
    const { kind, resource } = await this.required(path, creating)
    const raw = edit(resource)
    if (typeof raw !== 'string' || Buffer.from(raw).toString('utf8') !== raw) {
      throw new VfsError('INVALID_FORMAT', '资源需要有效的 UTF-8 文本', path)
    }
    const candidate = new Resource(raw)
    const detached: string[] = []
    if (kind === 'directory') {
      const existing = this.children(path, resource)
      const children = new Map(this.children(path, candidate).map(child => [nameKey(child.name), child]))
      for (const child of existing) {
        const next = children.get(nameKey(child.name))
        if (next && (next.kind !== child.kind || next.name !== child.name)) {
          throw new VfsError('INVALID_FORMAT', '不能直接替换已声明名称的类型或拼写', path)
        }
        if (!next) detached.push(childPath(path, child.name))
      }
    }
    const hooks = this.mounts.locate(path, kind).hooks
    for (const hook of hooks) await hook.prepare_edit_hook?.(path, resource.raw, raw)
    await this.stage(path, kind, candidate, creating)
    for (const address of detached) this.detached.add(address)
    const { error } = candidate.properties()
    if (error) this.diagnostics.push({ path, message: error })
    for (const hook of hooks) await this.after(path, 'after_edit', () => hook.after_edit_hook?.(path, resource.raw, raw))
  }

  edit(path: string, raw: string): Promise<void> { return this.change(path, () => raw) }
  writeRestored(path: string, raw: string): Promise<void> { return this.change(path, () => raw, true) }
  append(path: string, raw: string): Promise<void> { return this.change(path, current => current.raw + raw) }
  patch(path: string, oldText: string, newText: string): Promise<void> {
    return this.change(path, current => replaceUnique(current.raw, oldText, newText, path))
  }
  content(path: string, content: string, expectedRaw?: string): Promise<void> {
    return this.change(path, current => {
      if (expectedRaw !== undefined && current.raw !== expectedRaw) throw new VfsError('CONFLICT', '资源版本已变化', path)
      return current.withContent(content)
    })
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
  removeAttribute(path: string, key: string): Promise<void> {
    return this.change(path, current => current.withAttribute(key, undefined, path))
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
