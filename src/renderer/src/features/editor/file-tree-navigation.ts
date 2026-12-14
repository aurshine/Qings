import type { FileNode } from '../../global'

export type TreePosition = 'before' | 'after'

export function canMoveTreeEntry(source: FileNode, destination: string): boolean {
  return destination !== source.parentPath && destination !== source.path && !destination.startsWith(source.path + '/')
}

export function findTreeSiblings(nodes: FileNode[], path: string): FileNode[] {
  if (nodes.some(node => node.path === path)) return nodes
  for (const node of nodes) {
    if (!node.children?.length || !path.startsWith(node.path + '/')) continue
    return findTreeSiblings(node.children, path)
  }
  return []
}

export function treeMoveDestinations(nodes: FileNode[], root: string, source: FileNode): Array<{ path: string; label: string }> {
  const destinations = canMoveTreeEntry(source, root) ? [{ path: root, label: '分区根目录' }] : []
  const visit = (entries: FileNode[]) => {
    for (const entry of entries) {
      if (!entry.isDirectory || entry.path === source.path) continue
      if (canMoveTreeEntry(source, entry.path)) destinations.push({ path: entry.path, label: entry.path.slice(root.length + 1) })
      if (entry.children) visit(entry.children)
    }
  }
  visit(nodes)
  return destinations
}

// Keep directory documents with their own hits as well as ancestors of matching entries.
export function filterFileTree(nodes: FileNode[], query: string, hits: ReadonlyMap<string, unknown>, collapsed: Set<string>) {
  const expanded = new Set<string>()
  const needle = query.toLowerCase()
  const visit = (entries: FileNode[]): FileNode[] => entries.flatMap(node => {
    const children = node.children && visit(node.children)
    if (!children?.length && !hits.has(node.path) && !node.name.toLowerCase().includes(needle)) return []
    if ((children?.length || hits.has(node.path)) && !collapsed.has(node.path)) expanded.add(node.path)
    return [{ ...node, children }]
  })
  return { tree: visit(nodes), expanded }
}
