import type { ResourceChange } from '../../shared/project-ref'
import { hasEditorDraft } from './editor-draft-store'
import type { ProjectFileCommit } from './project-commit'
import { changeResources, isDocumentAddress, partitionOf, vfsCommitAddress } from './project-vfs'
import { turnChangeRecordAddress } from './turn-change-path'
import { getTurnChangeSummary, readTurnChangeDocument, type RecordedTurnChange } from './turn-change-store'
import { childPath, DIRECTORY_FILE, formatAttribute, parentPath, parseResourceText, segments, VfsError, type Child, type ResourceTransaction, type Snapshot } from './vfs'

type Entry = RecordedTurnChange & { address: string; kind: 'directory' | 'file' }
const currentText = (entry: Entry) => entry.current ?? entry.after
const conflict = (address: string) => new VfsError('CONFLICT', `资源在本轮之后已变化，无法撤回 ${address}`, address)

function children(raw: string | null): Child[] {
  if (raw === null) return []
  const { attributes, error } = parseResourceText(raw)
  const members = attributes.children ?? []
  if (error || !Array.isArray(members)) throw new VfsError('INVALID_FORMAT', '目录改动快照无效')
  return members as unknown as Child[]
}

function selectedEntries(entries: Map<string, Entry>, target?: Entry): Set<Entry> {
  const selected = new Set<Entry>()
  function include(entry: Entry) {
    if (entry.reverted || selected.has(entry)) return
    selected.add(entry)
    if (entry.kind !== 'directory') return
    const before = new Map(children(entry.before).map(child => [child.name, child.kind]))
    const after = new Map(children(currentText(entry)).map(child => [child.name, child.kind]))
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(name) === after.get(name)) continue
      const address = childPath(entry.address, name)
      const dependent = entries.get(address)
      if (!dependent || dependent.reverted) throw conflict(address)
      include(dependent)
    }
  }
  if (target) include(target)
  else for (const entry of entries.values()) include(entry)
  return selected
}

function revertChild(parent: Entry, raw: string, child: Entry): string {
  const original = children(parent.before)
  const name = segments(child.address).at(-1)!
  const current = children(raw)
  const remaining = current.filter(item => item.name !== name)
  if (child.before !== null) {
    const originalIndex = original.findIndex(item => item.name === name && item.kind === child.kind)
    if (originalIndex < 0) throw conflict(child.address)
    const following = new Set(original.slice(originalIndex + 1).map(item => item.name))
    const next = remaining.findIndex(item => following.has(item.name))
    const preceding = new Set(original.slice(0, originalIndex).map(item => item.name))
    const previous = remaining.findLastIndex(item => preceding.has(item.name))
    const index = next >= 0 ? next : previous >= 0 ? previous + 1 : Math.min(originalIndex, remaining.length)
    remaining.splice(index, 0, original[originalIndex])
  }
  if (parent.before !== null && JSON.stringify(original) === JSON.stringify(remaining)
    && formatAttribute(parent.before, parent.address, 'children', current.map(item => ({ ...item }))) === raw) {
    return parent.before
  }
  return formatAttribute(raw, parent.address, 'children', remaining.map(item => ({ ...item })))
}

function planRevert(entries: Map<string, Entry>, selected: Set<Entry>) {
  const desired = new Map([...selected].map(entry => [entry, entry.before]))
  for (const entry of selected) {
    if ((entry.before === null) === (currentText(entry) === null)) continue
    const parent = entries.get(parentPath(entry.address))
    if (parent && selected.has(parent)) continue
    const raw = parent && (desired.get(parent) ?? currentText(parent))
    if (!parent || parent.reverted || raw == null) {
      throw new VfsError('CONFLICT', `请先撤回所属目录 ${parentPath(entry.address)}，或撤回本轮全部改动`, entry.address)
    }
    desired.set(parent, revertChild(parent, raw, entry))
  }
  return desired
}

async function applyRevert(root: string, tx: ResourceTransaction, desired: Map<Entry, string | null>, guards: ProjectFileCommit[]) {
  const snapshots = new Map<string, Snapshot | null>()
  async function snapshot(address: string) {
    if (!snapshots.has(address)) snapshots.set(address, await tx.peek(address))
    return snapshots.get(address) ?? null
  }
  async function guard(address: string, kind: Entry['kind'], expected: string | null, restored?: string) {
    const { physicalPath, raw } = await tx.storedFile(address, kind)
    if (raw !== expected && !(restored !== undefined && (raw === null || raw === restored))) throw conflict(address)
    guards.push({ path: vfsCommitAddress(root, physicalPath), before: raw, after: raw, checkOnly: true })
  }
  const plannedAddresses = new Set([...desired.keys()].map(entry => entry.address))
  const checkedParents = new Set<string>()
  for (const [entry, raw] of desired) {
    if (entry.interleaved) {
      throw new VfsError('CONFLICT', `本轮多次写入之间还有其他修改，无法安全撤回 ${entry.address}`, entry.address)
    }
    const current = await snapshot(entry.address)
    const expected = currentText(entry)
    if ((current?.raw ?? null) !== expected || (current && current.kind !== entry.kind)) throw conflict(entry.address)
    if (expected === null) await guard(entry.address, entry.kind, entry.detached === undefined ? entry.before : entry.detached, raw ?? undefined)
    else await guard(entry.address, entry.kind, expected)
    let address = entry.address
    while (address !== '/') {
      address = parentPath(address)
      if (checkedParents.has(address)) break
      checkedParents.add(address)
      if (plannedAddresses.has(address)) continue
      const parent = await snapshot(address)
      if (parent?.kind !== 'directory') throw conflict(address)
      await guard(address, 'directory', parent.raw)
    }
  }
  // Publish directory declarations before staging the contents that depend on them.
  const ordered = [...desired].sort(([a], [b]) => segments(a.address).length - segments(b.address).length)
  for (const [entry, raw] of ordered) {
    if (raw === null || raw === currentText(entry)) continue
    if (currentText(entry) === null) await tx.writeRestored(entry.address, raw)
    else await tx.edit(entry.address, raw)
  }
}

export async function revertTurnChanges(root: string, id: string, path?: string) {
  const document = readTurnChangeDocument(root, id)
  if (!document) throw new Error('本轮改动记录不存在')
  const { record, raw } = document
  const entries = new Map<string, Entry>()
  for (const file of record.files) {
    const directory = file.path.endsWith(`/${DIRECTORY_FILE}`)
    const address = directory ? parentPath(file.path) : file.path
    segments(address)
    if (entries.has(address)) throw conflict(address)
    entries.set(address, { ...file, address, kind: directory ? 'directory' : 'file' })
  }
  const target = path === undefined ? undefined : [...entries.values()].find(entry => entry.path === path)
  if (path !== undefined && !target) throw new Error('本轮改动资源不存在')
  const selected = selectedEntries(entries, target)
  const desired = planRevert(entries, selected)
  const notifications: ResourceChange[] = []
  if (desired.size > 0) {
    const files = record.files.map(file => {
      const entry = entries.get(file.path.endsWith(`/${DIRECTORY_FILE}`) ? parentPath(file.path) : file.path)!
      if (!desired.has(entry)) return file
      const { current: _current, ...original } = file
      const updated = desired.get(entry)!
      return selected.has(entry) || updated === file.before ? { ...original, reverted: true } : { ...original, current: updated }
    })
    const guards: ProjectFileCommit[] = [{ path: turnChangeRecordAddress(id), before: raw, after: JSON.stringify({ ...record, files }) }]
    const addresses = [...desired.keys()].map(entry => entry.address)
    await changeResources(root, addresses, tx => applyRevert(root, tx, desired, guards), {
      additionalFiles: () => {
        for (const address of addresses) {
          if (isDocumentAddress(address) && hasEditorDraft(root, address)) {
            throw new VfsError('CONFLICT', `请先处理未保存的草稿 ${address}，再撤回改动`, address)
          }
        }
        return guards
      },
    })

    for (const partition of new Set(addresses.map(partitionOf))) {
      const affected = [...desired.keys()].filter(entry => partitionOf(entry.address) === partition)
      const resourceIds = affected.map(entry => entry.address)
      const kind = affected.some(entry => entry.kind === 'directory' || entry.before === null || entry.after === null) ? 'structure' : 'content'
      const path = resourceIds.includes(`/${partition}`) ? `/${partition}` : resourceIds[0]
      notifications.push({ scope: partition === 'skill' ? 'skills' : 'workspace', resourceId: path, path, resourceIds, kind })
    }
  }
  return { summary: getTurnChangeSummary(root, id), notifications }
}
