import type { PlotSketchDelta, PlotSketchLibrary } from './app-contracts'

export function applyPlotDelta(library: PlotSketchLibrary, delta: PlotSketchDelta): PlotSketchLibrary {
  if ('chain' in delta) return { ...library, chains: library.chains.map(chain => chain.id === delta.chain.id ? delta.chain : chain) }
  if (!('sketches' in delta)) {
    const chains = new Map(library.chains.map(chain => [chain.id, chain]))
    return { ...library, chains: delta.chainOrder.map(id => chains.get(id)!).filter(Boolean) }
  }
  const deleted = new Set(delta.deletedIds)
  const existingIds = new Set(library.sketches.map(item => item.id))
  const sketches = new Map(library.sketches.filter(item => !deleted.has(item.id)).map(item => [item.id, item]))
  const chains = new Map(library.chains.filter(item => !deleted.has(item.id)).map(item => [item.id, item]))
  for (const item of delta.sketches) sketches.set(item.id, item)
  for (const item of delta.chains) chains.set(item.id, item)
  const created = delta.sketches.filter(item => !existingIds.has(item.id))
  return { sketches: [...created, ...[...sketches.values()].filter(item => existingIds.has(item.id))], chains: delta.chainOrder ? delta.chainOrder.map(id => chains.get(id)!).filter(Boolean) : [...chains.values()] }
}

export function plotChainSketches(library: PlotSketchLibrary, chainId: string) {
  const byId = new Map(library.sketches.map(item => [item.id, item]))
  return library.chains.find(item => item.id === chainId)?.sketchIds.flatMap(id => { const item = byId.get(id); return item ? [item] : [] }) ?? []
}
