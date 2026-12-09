import fs from 'fs'
import path from 'path'
import { AsyncLocalStorage } from 'async_hooks'
import { redactDiagnostic } from '../../shared/diagnostic-text'
import { resolveProjectPath } from '../project/project-path-guard'

const MAX_LOG_BYTES = 2 * 1024 * 1024
const LOG_RETENTION_DAYS = 30
const LOG_CLEANUP_INTERVAL_MS = 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DATED_LOG_PATTERN = /^qings\.(\d{4}-\d{2}-\d{2})(?:\.([1-9]\d*))?\.log$/
const projectLogContext = new AsyncLocalStorage<string | null>()
const logFiles = new Map<string, { day: string; part: number }>()
let cleanupTimer: ReturnType<typeof setInterval> | undefined
let readCurrentProject: () => string | null = () => null

/** The desktop context owns the current project; logging only reads its routing provider. */
export function configureLogProjectProvider(provider: () => string | null): void {
  readCurrentProject = provider
}

export function withProjectLogContext<T>(root: string | null, work: () => T): T {
  return projectLogContext.run(root, work)
}

function redact(value: string): string {
  return redactDiagnostic(value).slice(0, 8000)
}

function describeError(error: unknown, seen = new Set<unknown>()): string {
  if (seen.has(error)) return '[circular cause]'
  seen.add(error)
  if (error instanceof Error) {
    const cause = 'cause' in error && error.cause ? `\nCaused by: ${describeError(error.cause, seen)}` : ''
    return redact(`${error.stack ?? `${error.name}: ${error.message}`}${cause}`)
  }
  return redact(String(error))
}

export function formatBeijingTimestamp(date = new Date()): string {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().replace('Z', '+08:00')
}

function cleanupLogs(directory: string, now: Date): void {
  const cutoffDay = formatBeijingTimestamp(new Date(now.getTime() - (LOG_RETENTION_DAYS - 1) * DAY_MS)).slice(0, 10)
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const match = DATED_LOG_PATTERN.exec(entry.name)
    if (!match || match[1] >= cutoffDay) continue
    try { fs.unlinkSync(path.join(directory, entry.name)) }
    catch (error) { console.error('[Qings] Failed to remove expired debug log:', error) }
  }
}

function logDirectory(root: string): string {
  return resolveProjectPath(root, 'logs', { mustExist: false, expect: 'directory' })
}

function startLogCleanup(): void {
  if (cleanupTimer) return
  cleanupTimer = setInterval(() => {
    try {
      const root = readCurrentProject()
      if (!root) return
      const directory = logDirectory(root)
      if (fs.existsSync(directory)) cleanupLogs(directory, new Date())
    } catch (error) {
      console.error('[Qings] Failed to clean debug logs:', error)
    }
  }, LOG_CLEANUP_INTERVAL_MS)
  cleanupTimer.unref()
}

function appendLog(root: string, directory: string, day: string, entry: string, now: Date): void {
  let state = logFiles.get(directory)
  if (!state || state.day !== day) {
    cleanupLogs(directory, now)
    let part = 0
    for (const name of fs.readdirSync(directory)) {
      const match = DATED_LOG_PATTERN.exec(name)
      if (match?.[1] === day) part = Math.max(part, Number(match[2] ?? 0))
    }
    state = { day, part }
    logFiles.set(directory, state)
  }
  const filename = () => resolveProjectPath(root, path.join(directory, `qings.${day}${state.part ? `.${state.part}` : ''}.log`), { mustExist: false, expect: 'file' })
  let file = filename()
  if (fs.existsSync(file) && fs.statSync(file).size + Buffer.byteLength(entry, 'utf8') > MAX_LOG_BYTES) {
    state.part += 1
    file = filename()
  }
  fs.appendFileSync(file, entry, 'utf8')
  startLogCleanup()
}

function writeLog(level: 'INFO' | 'WARN' | 'ERROR', area: string, context: Record<string, unknown>, error?: unknown): void {
  const now = new Date()
  const timestamp = formatBeijingTimestamp(now)
  const entry = `${timestamp} [${level}] [${area}] ${redact(JSON.stringify(context))}${error === undefined ? '' : `\n${describeError(error)}`}\n`
  if (level === 'ERROR') console.error(entry)
  else if (level === 'WARN') console.warn(entry)
  else console.info(entry)
  try {
    const contextualRoot = projectLogContext.getStore()
    const root = contextualRoot === undefined ? readCurrentProject() : contextualRoot
    if (!root) return
    const directory = logDirectory(root)
    fs.mkdirSync(directory, { recursive: true })
    appendLog(root, directory, timestamp.slice(0, 10), entry, now)
  } catch (writeError) {
    console.error('[Qings] Failed to write debug log:', writeError)
  }
}

export function logInfo(area: string, context: Record<string, unknown> = {}): void {
  writeLog('INFO', area, context)
}

export function logWarn(area: string, context: Record<string, unknown> = {}): void {
  writeLog('WARN', area, context)
}

export function logError(area: string, error: unknown, context: Record<string, unknown> = {}): void {
  writeLog('ERROR', area, context, error)
}

// Preserve routing information while keeping manuscript text, prompts, and credentials out of logs.
export function describeToolArgs(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).map(([key, value]) => {
    if (/key|token|secret|password|auth/i.test(key)) return [key, '[REDACTED]']
    if (['area', 'scope', 'operation', 'mode', 'name', 'path', 'file_path', 'chain', 'sketch', 'type'].includes(key) && typeof value === 'string') return [key, value.slice(0, 160)]
    if (typeof value === 'string') return [key, `<string ${value.length} chars>`]
    if (Array.isArray(value)) return [key, `<array ${value.length} items>`]
    if (typeof value === 'number' || typeof value === 'boolean') return [key, value]
    return [key, value === null ? null : typeof value]
  }))
}
