import { Worker } from 'node:worker_threads'
import workerPath from './search/resource-text-worker.ts?modulePath'
import { sha256Hex } from '../desktop/content-hash'
import type { ProjectWritingStatistics } from '../../shared/manuscript'
import { getProjectVfs, isDocumentAddress, partitionOf } from './project-vfs'
import { VfsError, type ResourceTransaction } from './vfs'

const CACHE_LIMIT = 4096
type Count = { digest: string; value: number }
type Request = { key?: string; controller: AbortController }
type ProjectStatistics = { cache: Map<string, Count>; active: Map<Request, Promise<ProjectWritingStatistics>> }
const projects = new Map<string, ProjectStatistics>()

export function getProjectWritingStatistics(root: string, addresses?: string[]): Promise<ProjectWritingStatistics> {
  if (addresses !== undefined && (!Array.isArray(addresses) || !addresses.every(address => isDocumentAddress(address) && partitionOf(address) === 'fiction'))) {
    throw new VfsError('INVALID_FORMAT', '统计文稿地址无效')
  }
  const selected = addresses && new Set(addresses)
  const key = selected ? JSON.stringify([...selected].sort()) : ''
  let stats = projects.get(root)
  if (!stats) {
    stats = { cache: new Map(), active: new Map() }
    projects.set(root, stats)
  }
  for (const [request, result] of stats.active) {
    if (request.key === key) return result
  }
  const request = { key, controller: new AbortController() }
  const state = stats
  const result = calculate(root, state.cache, request, selected).finally(() => state.active.delete(request))
  state.active.set(request, result)
  return result
}

async function calculate(root: string, cache: Map<string, Count>, request: Request, selected?: Set<string>) {
  const { signal } = request.controller
  const pool = await getProjectVfs(root)
  const sources = await pool.query('/fiction', async tx => {
    const sources: { path: string; content: string }[] = []
    const entries = selected ? selectedSnapshots(tx, selected) : tx.walk('/fiction')
    for await (const entry of entries) {
      if (entry.kind === 'file') sources.push({ path: entry.path, content: entry.content })
    }
    // A later request may follow a save while this snapshot is being counted.
    request.key = undefined
    return sources
  }, signal)
  const files: Record<string, number> = {}
  let total = 0
  let worker: Worker | undefined
  try {
    for (const { path, content } of sources) {
      signal.throwIfAborted()
      const digest = sha256Hex(content)
      let count = cache.get(path)
      if (count?.digest !== digest) {
        worker ??= new Worker(workerPath, { workerData: { operation: 'count' } })
        count = { digest, value: await countText(worker, content, signal) }
      }
      cache.delete(path)
      cache.set(path, count)
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
      files[path] = count.value
      total += count.value
    }
    return { total, files }
  } finally {
    await worker?.terminate()
  }
}

async function* selectedSnapshots(tx: Pick<ResourceTransaction, 'peek'>, addresses: ReadonlySet<string>) {
  for (const address of addresses) {
    const entry = await tx.peek(address)
    if (entry) yield entry
  }
}

function countText(worker: Worker, content: string, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      worker.off('message', message)
      worker.off('error', fail)
      worker.off('exit', exit)
      signal.removeEventListener('abort', abort)
    }
    function message(count: number) { cleanup(); resolve(count) }
    function fail(error: unknown) { cleanup(); reject(error) }
    function exit() { fail(new VfsError('IO_ERROR', '字数统计进程提前退出')) }
    function abort() { fail(new VfsError('CANCELLED', '字数统计已取消')) }
    worker.once('message', message)
    worker.once('error', fail)
    worker.once('exit', exit)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else worker.postMessage(content)
  })
}

export async function releaseWritingStatistics(root: string): Promise<void> {
  const state = projects.get(root)
  if (!state) return
  for (const request of state.active.keys()) request.controller.abort()
  await Promise.allSettled(state.active.values())
  if (projects.get(root) === state) projects.delete(root)
}
