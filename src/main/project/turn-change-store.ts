import fs from 'node:fs'
import path from 'node:path'
import { Type } from 'typebox'
import { parseSchema, StringEnum } from '../../shared/pi-schema'
import type { TurnChangeStatus, TurnChangeSummary, TurnFileChange } from '../../shared/turn-changes'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { resolveProjectPath } from './project-path-guard'
import { DIRECTORY_FILE, parentPath } from './vfs'

const TURN_ID = /^[a-zA-Z0-9_-]{1,160}$/
const directory = '.Qings/turn-changes'
const active = new Set<string>()
const text = Type.Union([Type.String(), Type.Null()])
const recordSchema = Type.Object({
  status: StringEnum(['completed', 'stopped', 'failed'] as const),
  files: Type.Array(Type.Object({ path: Type.String(), before: text, after: text })),
})

function recordPath(root: string, id: string): string {
  if (typeof id !== 'string' || !TURN_ID.test(id)) throw new Error('对话轮次标识无效')
  return resolveProjectPath(root, `${directory}/${id}.json`, { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export function beginTurnChanges(root: string, id: string) {
  const target = recordPath(root, id)
  if (active.has(target) || fs.existsSync(target)) throw new Error('对话轮次已存在，不能重复运行')
  active.add(target)
  const files = new Map<string, TurnFileChange>()
  return {
    record(changes: readonly TurnFileChange[]) {
      for (const change of changes) {
        const first = files.get(change.path)
        files.set(change.path, first ? { ...change, before: first.before } : change)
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
  const target = recordPath(root, id)
  if (!fs.existsSync(target)) return null
  return parseSchema(recordSchema, JSON.parse(fs.readFileSync(target, 'utf8')))
}

export function getTurnChangeSummary(root: string, id: string): TurnChangeSummary | null {
  const record = readTurnChanges(root, id)
  if (!record) return null
  return {
    id,
    status: record.status,
    files: record.files.map(({ path, before, after }) => ({
      path,
      displayPath: path.endsWith(`/${DIRECTORY_FILE}`) ? parentPath(path) : path,
      kind: before === null ? 'created' : after === null ? 'deleted' : 'modified',
    })),
  }
}

export function readTurnChangeFile(root: string, id: string, address: string): TurnFileChange {
  const file = readTurnChanges(root, id)?.files.find(entry => entry.path === address)
  if (!file) throw new Error('改动文件不存在')
  return file
}

export function clearTurnChanges(root: string): number {
  const folder = resolveProjectPath(root, directory, { mustExist: false, allowMissingParents: true, expect: 'directory' })
  if ([...active].some(target => path.dirname(target) === folder)) throw new Error('作品仍有运行中的 AI 任务，请结束任务后再清理历史改动')
  if (!fs.existsSync(folder)) return 0
  const entries = fs.readdirSync(folder).filter(name => name.endsWith('.json') && TURN_ID.test(name.slice(0, -5)))
  for (const name of entries) fs.unlinkSync(recordPath(root, name.slice(0, -5)))
  return entries.length
}
