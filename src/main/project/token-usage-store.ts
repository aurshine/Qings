import fs from 'fs'
import path from 'path'
import { Type } from 'typebox'
import { Value } from 'typebox/value'
import type { TokenUsageRecord } from '../../shared/usage-statistics'
import { resolveProjectPath } from './project-path-guard'

const FILE_NAME = 'pi-token-usage.jsonl'
interface Ledger { records: TokenUsageRecord[]; ids: Set<string> }
const cache = new Map<string, Ledger>()

function ledgerPath(root: string): string { return resolveProjectPath(root, FILE_NAME, { mustExist: false, allowMissingParents: true, expect: 'file' }) }

const count = Type.Number({ minimum: 0 })
const usageSchema = Type.Object({
  input: count, output: count, cacheRead: count, cacheWrite: count, totalTokens: count,
  cost: Type.Object({ input: count, output: count, cacheRead: count, cacheWrite: count, total: count }),
})
const recordFields = {
  id: Type.String({ minLength: 1 }), occurredAt: Type.Number(), model: Type.String(),
  source: Type.Union([Type.Literal('chat'), Type.Literal('title'), Type.Literal('memory')]),
  usage: Type.Object({ usage: usageSchema, stages: Type.Array(Type.Object({ stage: Type.String(), usage: usageSchema })) }),
}
const recordSchema = Type.Object({ ...recordFields, provider: Type.String({ pattern: '^[a-z0-9][a-z0-9._-]*$' }) })
const legacyRecordSchema = Type.Object({ ...recordFields, endpoint: Type.String() })

function loadRecords(root: string): Ledger {
  const file = ledgerPath(root)
  const cached = cache.get(file)
  if (cached) return cached
  const ledger: Ledger = { records: [], ids: new Set() }
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const entry: unknown = JSON.parse(line)
        const record = Value.Check(recordSchema, entry) ? entry
          : Value.Check(legacyRecordSchema, entry) ? { ...entry, provider: '' } : null
        if (!record || ledger.ids.has(record.id)) continue
        const { id, occurredAt, provider, model, source, usage } = record
        ledger.ids.add(id)
        ledger.records.push({ id, occurredAt, provider, model, source, usage })
      } catch { /* An incomplete final line must not hide earlier entries. */ }
    }
  }
  cache.set(file, ledger)
  return ledger
}

export function recordTokenUsage(root: string, record: TokenUsageRecord): void {
  if (!Value.Check(recordSchema, record) || record.usage.usage.totalTokens <= 0) return
  const { id, occurredAt, provider, model, source, usage } = record
  const stored: TokenUsageRecord = { id, occurredAt, provider, model, source, usage: structuredClone(usage) }
  const ledger = loadRecords(root)
  if (ledger.ids.has(record.id)) return
  const file = ledgerPath(root)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0
  if (size) {
    const last = Buffer.alloc(1)
    const handle = fs.openSync(file, 'r')
    try { fs.readSync(handle, last, 0, 1, size - 1) }
    finally { fs.closeSync(handle) }
    if (last[0] !== 10) fs.appendFileSync(file, '\n', 'utf8')
  }
  fs.appendFileSync(file, `${JSON.stringify(stored)}\n`, 'utf8')
  ledger.ids.add(record.id)
  ledger.records.push(stored)
}

export function getTokenUsageRecords(root: string): TokenUsageRecord[] {
  return [...loadRecords(root).records]
}

export function releaseTokenUsageCache(root: string): void {
  cache.delete(ledgerPath(root))
}
