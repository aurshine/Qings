import fs from 'node:fs'
import path from 'node:path'
import { Type } from 'typebox'
import { parseSchema, StringEnum } from '../../shared/pi-schema'
import type { TurnChangeStatus, TurnChangeSummary, TurnFileChange } from '../../shared/turn-changes'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { assertProjectCommitsReady } from './project-commit'
import { resolveProjectPath } from './project-path-guard'
import { isTurnChangeRecordAddress, turnChangeRecordAddress, TURN_CHANGES_DIRECTORY } from './turn-change-path'
import { DIRECTORY_FILE, parentPath, parseResourceText } from './vfs'

const active = new Set<string>()
const text = Type.Union([Type.String(), Type.Null()])
const recordSchema = Type.Object({
  status: StringEnum(['completed', 'stopped', 'failed'] as const),
  files: Type.Array(Type.Object({
    path: Type.String(), before: text, after: text,
    detached: Type.Optional(text),
    reverted: Type.Optional(Type.Literal(true)),
    current: Type.Optional(Type.String()),
    interleaved: Type.Optional(Type.Literal(true)),
  })),
})
export interface RecordedTurnChange extends TurnFileChange {
  detached?: string | null
  reverted?: true
  current?: string
  interleaved?: true
}

function recordPath(root: string, id: string): string {
  return resolveProjectPath(root, turnChangeRecordAddress(id), { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export function beginTurnChanges(root: string, id: string) {
  const target = recordPath(root, id)
  if (active.has(target) || fs.existsSync(target)) throw new Error('对话轮次已存在，不能重复运行')
  active.add(target)
  const files = new Map<string, RecordedTurnChange>()
  return {
    record(changes: readonly RecordedTurnChange[]) {
      for (const change of changes) {
        const first = files.get(change.path)
        const { detached, ...snapshot } = change
        const before = first ? first.before : snapshot.before
        const interleaved = first && (first.interleaved || first.after !== snapshot.before)
        files.set(change.path, {
          ...snapshot, before,
          ...(detached !== undefined && detached !== before ? { detached } : {}),
          ...(interleaved ? { interleaved: true } : {}),
        })
      }
    },
    finish(status: TurnChangeStatus) {
      try {
        if (!files.size) return
        const changed = [...files.values()].filter(file => file.before !== file.after)
        if (changed.length) writeTextFileAtomicSync(recordPath(root, id), JSON.stringify({ status, files: changed }))
      } finally {
        files.clear()
        active.delete(target)
      }
    },
  }
}

export function readTurnChanges(root: string, id: string) {
  return readTurnChangeDocument(root, id)?.record ?? null
}

export function readTurnChangeDocument(root: string, id: string) {
  const target = recordPath(root, id)
  if (!fs.existsSync(target)) return null
  const raw = fs.readFileSync(target, 'utf8')
  return { raw, record: parseSchema(recordSchema, JSON.parse(raw)) }
}

export function getTurnChangeSummary(root: string, id: string): TurnChangeSummary | null {
  const record = readTurnChanges(root, id)
  if (!record) return null
  return {
    id,
    status: record.status,
    files: record.files.map(({ path, before, after, reverted }) => ({
      path,
      displayPath: path.endsWith(`/${DIRECTORY_FILE}`) ? parentPath(path) : path,
      kind: before === null ? 'created' : after === null ? 'deleted' : 'modified',
      ...(reverted ? { reverted } : {}),
    })),
  }
}

export function readTurnChangeFile(root: string, id: string, address: string, projection?: 'content'): TurnFileChange {
  const file = readTurnChanges(root, id)?.files.find(entry => entry.path === address)
  if (!file) throw new Error('改动文件不存在')
  const { path, before, after } = file
  if (projection === 'content') {
    const body = (raw: string | null) => raw === null ? null : parseResourceText(raw).content
    return { path, before: body(before), after: body(after) }
  }
  return { path, before, after }
}

export function clearTurnChanges(root: string): number {
  assertProjectCommitsReady(root)
  const folder = resolveProjectPath(root, TURN_CHANGES_DIRECTORY, { mustExist: false, allowMissingParents: true, expect: 'directory' })
  if ([...active].some(target => path.dirname(target) === folder)) throw new Error('作品仍有运行中的 AI 任务，请结束任务后再清理历史改动')
  if (!fs.existsSync(folder)) return 0
  const entries = fs.readdirSync(folder).filter(name => isTurnChangeRecordAddress(`${TURN_CHANGES_DIRECTORY}/${name}`))
  for (const name of entries) fs.unlinkSync(recordPath(root, name.slice(0, -5)))
  return entries.length
}
