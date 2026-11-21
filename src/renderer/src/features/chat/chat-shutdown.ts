const stoppers = new Map<string, Set<() => Promise<void>>>()
const pending = new Map<string, Set<Promise<void>>>()

export function registerChatStopper(root: string, stop: () => Promise<void>) {
  const entries = stoppers.get(root) ?? new Set()
  entries.add(stop); stoppers.set(root, entries)
  return () => { entries.delete(stop); if (!entries.size) stoppers.delete(root) }
}

export function trackChatOperation(root: string, operation: Promise<void>): Promise<void> {
  const entries = pending.get(root) ?? new Set()
  entries.add(operation); pending.set(root, entries)
  void operation.finally(() => { entries.delete(operation); if (!entries.size) pending.delete(root) }).catch(() => {})
  return operation
}

export async function flushChatOperations(root?: string): Promise<void> {
  const roots = root ? [root] : [...new Set([...stoppers.keys(), ...pending.keys()])]
  for (const key of roots) {
    await Promise.all([...(stoppers.get(key) ?? [])].map(stop => stop()))
    await Promise.all([...(pending.get(key) ?? [])])
  }
}
