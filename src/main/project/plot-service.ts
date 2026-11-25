import { sha256Hex } from '../desktop/content-hash'
import type { PlotSketch, PlotSketchSummary, PlotSketchChain, PlotSketchLibrary, PlotSketchDelta } from '../../shared/app-contracts'
import type { ResourceChangeKind } from '../../shared/project-ref'
import { changeResources, getProjectVfs } from './project-vfs'
import { ProjectCommitError, type ProjectCommitResult } from './project-commit'
import { SKETCH_TYPES } from '../../shared/sketch-types'
import { childPath, parentPath, segments, type ResourceTransaction, type Snapshot, VfsError } from './vfs'
import { checkDigest, directChild } from './resource-validation'
import type { ResourceMutation } from './resource-mutation'
import { searchLiteralResourceText } from './search/project-search-service'

const SKETCH_ROOT = '/sketch'
export const PLOT_LIBRARY_RESOURCE_ID = 'plot-library'
type View = Pick<ResourceTransaction, 'snapshot'>
type Outcome = { sketch?: PlotSketchSummary; chain?: PlotSketchChain }
type PlotChange = Outcome & { kind: ResourceChangeKind; resourceId?: string }
export type PlotMutation = ResourceMutation<Outcome & { status: 'committed' | 'unchanged'; delta: PlotSketchDelta }>
type PlotFailure = { success: false } & Exclude<ProjectCommitResult, { status: 'committed' | 'unchanged' }>

export function plotMutationFailure(error: unknown): PlotFailure {
  if (error instanceof ProjectCommitError) return { success: false, ...error.result }
  if (error instanceof VfsError) {
    return { success: false, status: error.code === 'CONFLICT' ? 'conflict' : error.code === 'NOT_FOUND' ? 'missing' : 'invalid', committedPaths: [], message: error.message }
  }
  return { success: false, status: 'failed', committedPaths: [], message: error instanceof Error ? error.message : String(error) }
}

function sketchAddress(address: string, kind: 'file' | 'directory'): string {
  const parts = segments(address)
  if (parts[0] !== 'sketch' || parts.length !== (kind === 'file' ? 3 : 2)) {
    throw new VfsError('INVALID_PATH', '草图或剧情链地址无效')
  }
  return address
}

function basename(address: string): string { return address.slice(address.lastIndexOf('/') + 1) }

function sketchSummary(entry: Snapshot): PlotSketchSummary {
  sketchAddress(entry.path, 'file')
  if (entry.kind !== 'file') throw new VfsError('INVALID_PATH', '需要草图地址', entry.path)
  const title = basename(entry.path).slice(0, -3)
  const value = entry.attributes.type
  const type = SKETCH_TYPES.find(type => type === value) ?? '其他'
  return {
    id: entry.path, path: entry.path, title, displayTitle: title, type, chainId: parentPath(entry.path),
    excerpt: entry.content.trim().slice(0, 240), formatError: entry.diagnostics[0]?.message,
    contentRevision: sha256Hex(entry.content), digest: sha256Hex(entry.raw),
  }
}

async function chain(tx: View, address: string): Promise<PlotSketchChain> {
  sketchAddress(address, 'directory')
  const directory = await tx.snapshot(address)
  if (directory.kind !== 'directory') throw new VfsError('INVALID_PATH', '需要剧情链地址', address)
  return {
    id: address, title: basename(address), sketchIds: directory.children.map(item => childPath(address, item.name)),
    digest: sha256Hex(directory.raw),
  }
}

async function library(tx: View): Promise<PlotSketchLibrary> {
  const chains: PlotSketchChain[] = []
  const sketches: PlotSketchSummary[] = []
  for (const item of (await tx.snapshot(SKETCH_ROOT)).children) {
    const current = await chain(tx, childPath(SKETCH_ROOT, item.name))
    chains.push(current)
    for (const address of current.sketchIds) sketches.push(sketchSummary(await tx.snapshot(address)))
  }
  return { chains, sketches }
}

export async function listPlotSketches(root: string) {
  return (await getProjectVfs(root)).query(SKETCH_ROOT, library)
}

export async function readPlotSketch(root: string, id: string): Promise<PlotSketch> {
  sketchAddress(id, 'file')
  return (await getProjectVfs(root)).query(id, async tx => {
    const entry = await tx.snapshot(id)
    return { ...sketchSummary(entry), content: entry.content }
  })
}

export async function searchPlotSketches(root: string, input: { query: string; chainId?: string }) {
  if (typeof input.query !== 'string') throw new VfsError('INVALID_FORMAT', '草图查询无效')
  if (!input.query.trim()) return { ids: [], incomplete: [] }
  const target = input.chainId ? sketchAddress(input.chainId, 'directory') : SKETCH_ROOT
  const response = await searchLiteralResourceText(root, 'sketch', target, input.query.trim())
  return { ids: [...new Set(response.hits.map(hit => hit.path))], incomplete: response.errors.map(error => error.path) }
}

function mutate(root: string, action: (tx: ResourceTransaction) => Promise<PlotChange>): Promise<PlotMutation> {
  return commitPlot(root, async tx => {
    const before = await library(tx)
    const result = await action(tx)
    const after = await library(tx)
    const prior = new Map([...before.chains, ...before.sketches].map(item => [item.id, item]))
    const current = new Set([...after.chains, ...after.sketches].map(item => item.id))
    function modified(item: PlotSketchChain | PlotSketchSummary) {
      return JSON.stringify(item) !== JSON.stringify(prior.get(item.id))
    }
    return {
      ...result, delta: { sketches: after.sketches.filter(modified), chains: after.chains.filter(modified),
        deletedIds: [...prior.keys()].filter(id => !current.has(id)), chainOrder: after.chains.map(item => item.id) },
    }
  })
}

async function commitPlot(root: string, action: (tx: ResourceTransaction) => Promise<PlotChange & { delta: PlotSketchDelta }>): Promise<PlotMutation> {
  const { value, changed } = await changeResources(root, [SKETCH_ROOT], action)
  const { kind, resourceId, ...result } = value
  const { delta } = result
  const libraryDelta = 'sketches' in delta ? delta : undefined
  return {
    value: { ...result, status: changed ? 'committed' : 'unchanged' },
    change: changed ? {
      scope: 'plot', kind, resourceId: result.sketch?.id ?? result.chain?.id ?? resourceId ?? PLOT_LIBRARY_RESOURCE_ID,
      resourceIds: libraryDelta ? [...libraryDelta.sketches.map(item => item.id), ...libraryDelta.chains.map(item => item.id), ...libraryDelta.deletedIds]
        : result.chain ? [result.chain.id] : [],
      path: result.sketch?.path ?? SKETCH_ROOT,
      ...('sketches' in delta ? {} : { plotOrder: delta }),
    } : undefined,
  }
}

function sketchName(title: string): string {
  if (typeof title !== 'string') throw new VfsError('INVALID_FORMAT', '草图标题无效')
  return title.trim() + '.md'
}

export function createPlotSketch(root: string, input: { chainId: string; title: string; content: string; type?: string; position?: number; copyFrom?: string }) {
  const owner = sketchAddress(input.chainId, 'directory')
  const address = directChild(owner, sketchName(input.title))
  return mutate(root, async tx => {
    if (typeof input.content !== 'string') throw new VfsError('INVALID_FORMAT', '草图正文无效')
    if (input.copyFrom) {
      await tx.copy(sketchAddress(input.copyFrom, 'file'), address)
      if (input.position !== undefined) {
        const names = (await tx.snapshot(owner)).children.map(item => item.name).filter(name => name !== basename(address))
        names.splice(input.position, 0, basename(address))
        await tx.order(owner, names)
      }
    } else {
      await tx.declare(address, 'file', input.position)
      if (input.content || input.type !== undefined) await tx.document(address, input.content, input.type === undefined ? {} : { type: input.type })
    }
    return { kind: 'structure', sketch: sketchSummary(await tx.snapshot(address)) }
  })
}

export function updatePlotSketch(root: string, input: { path: string; expectedDigest: string; title?: string; content?: string; type?: string }) {
  const source = sketchAddress(input.path, 'file')
  return mutate(root, async tx => {
    const entry = await tx.snapshot(source)
    checkDigest(entry, input.expectedDigest)
    const target = input.title === undefined ? source : directChild(parentPath(source), sketchName(input.title))
    if (target !== source) await tx.move(source, target)
    if (input.content !== undefined || input.type !== undefined) {
      if (input.content !== undefined && typeof input.content !== 'string') throw new VfsError('INVALID_FORMAT', '草图正文无效')
      await tx.document(target, input.content ?? entry.content, input.type === undefined ? {} : { type: input.type })
    }
    const kind = target !== source ? 'structure' : input.content === undefined ? 'metadata' : 'content'
    return { kind, sketch: sketchSummary(await tx.snapshot(target)) }
  })
}

export function deletePlotSketch(root: string, input: { id: string; expectedDigest: string }) {
  const address = sketchAddress(input.id, 'file')
  return mutate(root, async tx => {
    checkDigest(await tx.snapshot(address), input.expectedDigest)
    await tx.delete(address)
    return { kind: 'deleted', resourceId: address }
  })
}

export function createPlotSketchChain(root: string, input: { title: string }) {
  const address = directChild(SKETCH_ROOT, input.title.trim())
  return mutate(root, async tx => {
    await tx.declare(address, 'directory')
    return { kind: 'structure', chain: await chain(tx, address) }
  })
}

export function renamePlotSketchChain(root: string, input: { id: string; title: string; expectedDigest: string }) {
  const source = sketchAddress(input.id, 'directory')
  const target = directChild(SKETCH_ROOT, input.title.trim())
  return mutate(root, async tx => {
    checkDigest(await tx.snapshot(source), input.expectedDigest)
    if (target !== source) await tx.move(source, target)
    return { kind: 'structure', chain: await chain(tx, target) }
  })
}

export function deletePlotSketchChain(root: string, input: { id: string; expectedDigest: string }) {
  const address = sketchAddress(input.id, 'directory')
  return mutate(root, async tx => {
    checkDigest(await tx.snapshot(address), input.expectedDigest)
    await tx.delete(address)
    return { kind: 'deleted', resourceId: address }
  })
}

export function setPlotSketchChainOrder(root: string, input: { chainId: string; orderedSketchIds: string[]; expectedDigest: string }) {
  const address = sketchAddress(input.chainId, 'directory')
  if (!Array.isArray(input.orderedSketchIds)) throw new VfsError('INVALID_FORMAT', '草图顺序无效')
  const ids = input.orderedSketchIds.map(id => sketchAddress(id, 'file'))
  const moved = ids.filter(id => parentPath(id) !== address)
  const reorder = async (tx: ResourceTransaction) => {
    checkDigest(await tx.snapshot(address), input.expectedDigest)
    for (const from of moved) await tx.move(from, childPath(address, basename(from)))
    await tx.order(address, ids.map(basename))
    return chain(tx, address)
  }
  if (moved.length) return mutate(root, async tx => ({ kind: 'structure', chain: await reorder(tx) }))
  return commitPlot(root, async tx => {
    const updated = await reorder(tx)
    return { kind: 'structure', chain: updated, delta: { chain: updated } }
  })
}

export function configurePlotChains(root: string, input: { orderedChainIds?: string[]; expectedDigest: string }) {
  return commitPlot(root, async tx => {
    const current = (await tx.snapshot(SKETCH_ROOT)).children.map(item => childPath(SKETCH_ROOT, item.name))
    if (sha256Hex(JSON.stringify(current)) !== input.expectedDigest) throw new VfsError('CONFLICT', '剧情链列表已变化')
    if (!Array.isArray(input.orderedChainIds)) throw new VfsError('INVALID_FORMAT', '剧情链顺序无效')
    const chainOrder = input.orderedChainIds.map(id => sketchAddress(id, 'directory'))
    await tx.order(SKETCH_ROOT, chainOrder.map(basename))
    return { kind: 'structure', delta: { chainOrder } }
  })
}
