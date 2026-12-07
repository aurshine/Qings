import { Worker } from 'node:worker_threads'
import workerPath from './search/resource-text-worker.ts?modulePath'
import { sha256Hex } from '../desktop/content-hash'
import type { ProjectWritingStatistics } from '../../shared/manuscript'
import { getProjectVfs, isDocumentAddress, partitionOf } from './project-vfs'
import { VfsError, type ResourceTransaction } from './vfs'

const CACHE_LIMIT = 4096
type Count = { digest: string; value: number }
type Request = { controller: AbortController; result: Promise<ProjectWritingStatistics> }
type ProjectStatistics = { cache: Map<string, Count>; active: Map<string, Request> }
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
  const active = stats.active.get(key)
  if (active) return active.result
  const controller = new AbortController()
  const state = stats
  const result = calculate(root, state.cache, controller.signal, selected).finally(() => state.active.delete(key))
  state.active.set(key, { controller, result })
  return result
}

async function calculate(root: string, cache: Map<string, Count>, signal: AbortSignal, selected?: Set<string>) {
  const pool = await getProjectVfs(root)
  let worker: Worker | undefined
  try {
    return await pool.query('/fiction', async tx => {
      const files: Record<string, number> = {}
      let total = 0
      const entries = selected ? selectedSnapshots(tx, selected) : tx.walk('/fiction')
      for await (const entry of entries) {
        if (entry.kind !== 'file') continue
        const digest = sha256Hex(entry.content)
        let count = cache.get(entry.path)
        if (count?.digest !== digest) {
          worker ??= new Worker(workerPath, { workerData: { operation: 'count' } })
          count = { digest, value: await countText(worker, entry.content, signal) }
        }
        cache.delete(entry.path)
        cache.set(entry.path, count)
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
        files[entry.path] = count.value
        total += count.value
      }
      return { total, files }
    }, signal)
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
  for (const request of state.active.values()) request.controller.abort()
  await Promise.allSettled([...state.active.values()].map(request => request.result))
  if (projects.get(root) === state) projects.delete(root)
}
