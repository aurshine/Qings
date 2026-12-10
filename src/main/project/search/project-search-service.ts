import { Worker } from 'node:worker_threads'
import workerPath from './resource-text-worker.ts?modulePath'
import { compileSearchQuery, type SearchPartition, type SearchInput, type SearchResponse } from '../../../shared/search'
import { getProjectVfs, partitionOf } from '../project-vfs'
import { childPath, isWithinMount, segments, VfsError, type Snapshot } from '../vfs'

const SEARCH_TIMEOUT_MS = 30_000
interface ActiveSearch { controller: AbortController; done: Promise<void> }
const activeSearches = new Map<string, Set<ActiveSearch>>()
interface SearchAuthorization { partitions: SearchPartition[]; fictionPaths?: readonly string[] }
interface SearchOptions { signal?: AbortSignal; skipTargetBody?: boolean; requireDirectory?: boolean }

export function searchLiteralResourceText(root: string, partition: SearchPartition, text: string): Promise<SearchResponse> {
  const query = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return searchProject(root, { partitions: [partition] }, { path: '/' + partition, query, limit: -1 }, { skipTargetBody: true })
}

export async function searchProject(root: string, auth: SearchAuthorization, input: SearchInput, { signal, skipTargetBody = false, requireDirectory = false }: SearchOptions = {}): Promise<SearchResponse> {
  try { compileSearchQuery(input.query) }
  catch (error) {
    const detail = error instanceof Error ? error.message : 'query 的正则表达式无效'
    throw new VfsError('INVALID_FORMAT', detail + '。如需搜索字面字符，请转义正则元字符。', input.path)
  }
  segments(input.path)
  const offset = input.offset ?? 1, limit = input.limit ?? 50
  if (!Number.isSafeInteger(offset) || offset < 1) throw new VfsError('INVALID_FORMAT', 'offset 必须是从 1 开始的安全整数', input.path)
  if (!Number.isSafeInteger(limit) || limit === 0) throw new VfsError('INVALID_FORMAT', 'limit 必须是非零安全整数；负数表示返回剩余结果', input.path)
  const partition = partitionOf(input.path)
  if (input.path === '/' ? !auth.partitions.length : !auth.partitions.some(allowed => allowed === partition)) {
    throw new VfsError('UNSUPPORTED', '当前调用无权搜索此资源范围', input.path)
  }
  if (partition === 'fiction' && auth.fictionPaths && !inReadScope(input.path, auth.fictionPaths)) {
    throw new VfsError('UNSUPPORTED', '当前调用无权搜索此资源范围', input.path)
  }
  const controller = new AbortController()
  let complete!: () => void
  const entry = { controller, done: new Promise<void>(resolve => { complete = resolve }) }
  const active = activeSearches.get(root) ?? new Set<ActiveSearch>()
  active.add(entry)
  activeSearches.set(root, active)
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  let workerError: Error | undefined
  let worker: Worker | undefined
  const errors: SearchResponse['errors'] = []
  try {
    const pool = await getProjectVfs(root)
    const sources = await pool.query(input.path, async tx => {
      const sources: SearchSource[] = []
      async function visit(address: string, target = false): Promise<void> {
        combined.throwIfAborted()
        if (partitionOf(address) === 'fiction' && auth.fictionPaths && !inReadScope(address, auth.fictionPaths)) return
        let item: Snapshot
        try { item = await tx.snapshot(address, target && requireDirectory) }
        catch (error) {
          if (target || combined.aborted) throw error
          errors.push({ path: address, code: error instanceof VfsError ? error.code : 'IO_ERROR', message: error instanceof VfsError ? error.message : '无法读取资源' })
          return
        }
        if (item.content && (!target || !skipTargetBody)) {
          sources.push({ address, content: item.content })
        }
        for (const child of item.children) {
          if (address === '/' && !auth.partitions.some(partition => partition === child.name)) continue
          await visit(childPath(address, child.name))
        }
      }
      await visit(input.path, true)
      return sources
    }, combined)
    combined.throwIfAborted()
    // Match a single view of the committed resources outside the project queue.
    const scanner = worker = new Worker(workerPath, { workerData: { query: input.query, offset, limit } })
    scanner.on('error', error => { workerError = error instanceof Error ? error : new Error(String(error)) })
    for (const source of sources) await exchange(scanner, source, combined, workerError)
    const { hits, total } = await exchange(scanner, null, combined, workerError)
    return { path: input.path, query: input.query, hits, errors,
      pagination: { total, offset, limit, reached_end: offset - 1 + hits.length >= total } }
  } finally {
    try { await worker?.terminate() }
    finally {
      active.delete(entry)
      complete()
      if (!active.size && activeSearches.get(root) === active) activeSearches.delete(root)
    }
  }
}

function inReadScope(path: string, allowed: readonly string[]): boolean {
  return allowed.some(address => isWithinMount(address, path))
}

type SearchSource = { address: string; content: string }
type SearchReply = { hits: SearchResponse['hits']; total: number; error?: string }
function exchange(worker: Worker, source: SearchSource | null, signal: AbortSignal, earlierError?: Error): Promise<SearchReply> {
  if (earlierError) return Promise.reject(earlierError)
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.off('message', message)
      worker.off('exit', exit)
      worker.off('error', fail)
    }
    function fail(error: unknown) { cleanup(); reject(error) }
    function abort() { fail(new VfsError('CANCELLED', '搜索已取消')) }
    function exit() { fail(new VfsError('IO_ERROR', '搜索进程提前退出')) }
    function message(reply: SearchReply) {
      if (reply.error) fail(new VfsError('IO_ERROR', reply.error))
      else { cleanup(); resolve(reply) }
    }
    const timer = setTimeout(() => fail(new VfsError('IO_ERROR', '搜索超过 30 秒没有进展，请简化正则或缩小范围')), SEARCH_TIMEOUT_MS)
    worker.once('message', message)
    worker.once('exit', exit)
    worker.once('error', fail)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else worker.postMessage(source)
  })
}

export async function releaseProjectSearch(root: string): Promise<void> {
  const active = [...activeSearches.get(root) ?? []]
  for (const search of active) search.controller.abort()
  await Promise.all(active.map(search => search.done))
}
