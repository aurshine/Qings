import fs from 'node:fs'
import { Type, type Static } from 'typebox'
import { Value } from 'typebox/value'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { resolveProjectPath } from './project-path-guard'

const text = Type.String({ minLength: 1, maxLength: 512 })
const turn = Type.Object({
  sessionId: text, requestId: text, size: Type.Integer({ minimum: 1 }),
  fallback: Type.Object({ provider: text, model: text }),
})
const note = Type.Object({
  id: text, dimension: text, scope: text, hypothesis: text, evidence: text,
  sessionId: text, requestId: text, expires: Type.Number(), remaining: Type.Integer({ minimum: 1 }),
})
export const MAX_NOTES = 12
const schema = Type.Object({
  stats: Type.Optional(Type.Object({ lastLearned: Type.Number(), count: Type.Integer({ minimum: 1 }) })),
  pending: Type.Array(turn), notes: Type.Array(note, { maxItems: MAX_NOTES }),
})
export type WorkingNote = Static<typeof note>
export type MemoryWork = Static<typeof schema>
const MAX_BYTES = 2 * 1024 * 1024

function filename(root: string) {
  return resolveProjectPath(root, 'pi/memory-work.json', { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export function readMemoryWork(root: string): MemoryWork {
  const file = filename(root)
  if (!fs.existsSync(file)) return { pending: [], notes: [] }
  if (fs.statSync(file).size > MAX_BYTES) throw new Error('记忆工作记录过大')
  const data: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Value.Check(schema, data)) throw new Error('记忆工作记录损坏')
  return data
}

export function saveMemoryWork(root: string, work: MemoryWork) {
  const file = filename(root)
  if (!work.stats && !work.notes.length && !work.pending.length) {
    fs.rmSync(file, { force: true })
    return
  }
  const data = JSON.stringify(work)
  if (!Value.Check(schema, work) || Buffer.byteLength(data) > MAX_BYTES) throw new Error('记忆工作记录无效或过大')
  writeTextFileAtomicSync(file, data)
}
