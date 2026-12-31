import { DEFAULT_MEMORY_SCHEDULE, MEMORY_PRESETS, type MemorySchedule, type MemoryStatus } from '../../../shared/ai-settings'
import type { SessionManager } from '@earendil-works/pi-coding-agent'
import type { UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import type { ResourceChange } from '../../../shared/project-ref'
import { logError } from '../../desktop/debug-log'
import type { InputMetadata } from '../../sessions/chat-input-schema'
import { readAISettings } from '../../project/ai-settings-store'
import { readTurnChanges } from '../../project/turn-change-store'
import { openPiSession } from '../../sessions/pi-session-store'
import { readMemoryWork, saveMemoryWork, type MemoryWork } from '../../project/memory-work-store'
import { parseResourceText } from '../../project/vfs'

export interface MemoryMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  current: boolean
  turn?: string
}

export interface BackgroundMemoryOptions {
  root: string
  sessionId: string
  requestId: string
  fallback: ProjectModelRef
  messages: MemoryMessage[]
  onResourceChange: (change: ResourceChange) => void
  onUsage: (usage: UsageReport, model: ProjectModelRef) => void
  onError: (message: string) => void
}

// Check untruncated author text, including delivered steering, before any auxiliary request.
function declinesMemory(text: string) {
  const compact = text.replace(/\s+/g, '')
  return /只读|(?:不(?:要|用|许|得|必|能|想让你)?|别|禁止|无需|勿)(?:再|自动|主动)?(?:保存|记录|记住|记一下|记下来|学习|留存|存储|(?:修改|更新|改|写入|写进|存入|记入|写)(?:任何|项目|长期)?(?:记忆|资源|文件))/.test(compact)
    || /(?:别|不要|勿)(?:把|将)[^。！？]{0,64}(?:保存|记住|记入|记到|记为|当作创作偏好|记忆)/.test(compact)
    || /\bread[- ]only\b|\b(?:do not|don't|don’t|never)\s+(?:save|remember|store|record|learn|memorize|write)\b/i.test(text)
}

type Branch = ReturnType<SessionManager['getBranch']>

function turnMessages(entries: Branch, current: boolean): MemoryMessage[] {
  let metadata: InputMetadata | undefined
  const messages: MemoryMessage[] = []
  let available = current ? 12_000 : 6_000
  for (const entry of entries) {
    if (entry.type === 'custom' && entry.customType === 'qings.input') metadata = entry.data as InputMetadata
    if (entry.type !== 'message') continue
    const { role } = entry.message
    if (role !== 'user' && role !== 'assistant') continue
    const { content } = entry.message
    const plain = typeof content === 'string' ? content : content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n')
    let text = plain.trim()
    if (role === 'user') {
      const body = metadata?.bodyParts?.flatMap(part => part.type === 'text' ? [part.text] : []).join('')
      text = (metadata?.sourceText ?? body ?? plain).trim()
      metadata = undefined
      if (text.length > available || declinesMemory(text)) return []
      available -= text.length
    }
    if (text) messages.push({ id: entry.id, role, text, current })
  }
  if (!messages.some(message => message.role === 'user')) return []
  // Keep author messages intact and prioritize the final draft over interim assistant output.
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role !== 'assistant') continue
    message.text = message.text.slice(0, available)
    available -= message.text.length
  }
  return messages.filter(message => message.text)
}

function appendDraft(root: string, requestId: string, messages: MemoryMessage[]) {
  if (!messages.length) return
  const record = readTurnChanges(root, requestId)
  if (record?.status !== 'completed') return
  let remaining = 2_000
  for (const file of record.files) {
    if (remaining < 100) break
    if (!/^\/(fiction|backstage)\//.test(file.path) || file.path.endsWith('/.directory.md')
      || !file.after || file.reverted || file.interleaved) continue
    const before = file.before ? parseResourceText(file.before).content : ''
    const after = parseResourceText(file.after).content
    if (!after || before === after) continue
    let offset = 0
    while (offset < after.length && before[offset] === after[offset]) offset++
    const excerpt = after.slice(Math.max(0, offset - 100), offset + 800)
    const text = ('助手工具改稿片段 ' + file.path + '\n' + excerpt).slice(0, remaining)
    messages.push({ id: 'draft-' + requestId + '-' + messages.length, role: 'assistant', text, current: messages[0].current })
    remaining -= text.length
  }
}

/** Snapshot the active branch before appending its terminal run marker. */
export function memoryContext(root: string, manager: SessionManager, requestId: string): MemoryMessage[] {
  if (!readAISettings(root).backgroundMemory) return []
  return contextFromBranch(root, manager.getBranch(), requestId)
}

function contextFromBranch(root: string, branch: Branch, requestId: string): MemoryMessage[] {
  const start = branch.findIndex(entry => entry.type === 'custom' && entry.customType === 'qings.input'
    && (entry.data as InputMetadata).requestId === requestId)
  if (start === -1) return []
  const current = turnMessages(branch.slice(start), true)
  if (!current.length) return []
  // A reply produced after the feedback cannot be evidence for that feedback.
  const lastAuthor = current.findLastIndex(message => message.role === 'user')
  current.splice(lastAuthor + 1)
  for (const message of current) message.turn = requestId
  const previous = branch.slice(0, start).findLast(entry => entry.type === 'custom' && entry.customType === 'qings.run')
  if (previous?.type !== 'custom') return current
  const run = previous.data as { requestId: string; status: string; memoryContext?: boolean }
  if (run.status !== 'completed' || !run.memoryContext) return current
  const index = branch.findIndex(entry => entry.type === 'custom' && entry.customType === 'qings.input'
    && (entry.data as InputMetadata).requestId === run.requestId)
  if (index === -1) return current
  const prior = turnMessages(branch.slice(index, branch.indexOf(previous)), false)
  appendDraft(root, run.requestId, prior)
  for (const message of prior) message.turn = run.requestId
  return [...prior, ...current]
}

export type MemoryCallbacks = Pick<BackgroundMemoryOptions, 'onUsage' | 'onError' | 'onResourceChange'>
type Turn = MemoryWork['pending'][number]
function limits(schedule: MemorySchedule) {
  return schedule.frequency === 'custom' ? schedule.custom : MEMORY_PRESETS[schedule.frequency]
}

function countToday(stats: MemoryWork['stats'], now: number) {
  return stats && new Date(stats.lastLearned).toDateString() === new Date(now).toDateString() ? stats.count : 0
}

interface Queue {
  schedule: MemorySchedule
  error?: string
  work: MemoryWork
  callbacks: MemoryCallbacks
  timer?: NodeJS.Timeout
  controller: AbortController
  tail: Promise<void>
  scheduled: number
}
const queues = new Map<string, Queue>()

function memoryErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('未保存的编辑草稿')) return '记忆文档有未保存的编辑草稿，已跳过本批学习。'
  if (message.includes('记忆工作记录')) return '记忆工作记录损坏或过大，已跳过本批学习。'
  if ((error instanceof Error && error.name === 'TimeoutError') || /超时|timeout/i.test(message)) {
    return '后台记忆分析超时，已跳过本批学习。'
  }
  return '请检查辅助模型配置、工作记录和未保存的记忆文档。'
}

function report(callbacks: MemoryCallbacks, error: unknown) {
  logError('agent.memory', error)
  try { callbacks.onError(memoryErrorMessage(error)) }
  catch (cause) { logError('agent.memory.notification', cause) }
}

// Reconstruct only eligible turns on the active branch. The queue holds no transcript copies.
function materialize(root: string, turns: Turn[]) {
  const branch = openPiSession(root, turns[0].sessionId).getBranch()
  const messages = new Map<string, MemoryMessage>()
  for (const turn of turns) {
    const end = branch.findIndex(entry => entry.type === 'custom' && entry.customType === 'qings.run'
      && (entry.data as { requestId: string }).requestId === turn.requestId)
    const marker = branch[end]
    if (marker?.type !== 'custom') continue
    const run = marker.data as { status: string; memoryContext?: boolean }
    if (run.status !== 'completed' || !run.memoryContext) continue
    for (const m of contextFromBranch(root, branch.slice(0, end), turn.requestId)) {
      if (!messages.has(m.id) || m.current) messages.set(m.id, m)
    }
  }
  return [...messages.values()]
}

async function drain(root: string, queue: Queue) {
  const { signal } = queue.controller
  while (queue.scheduled && !signal.aborted && readAISettings(root).backgroundMemory) {
    const { turns, characters } = limits(queue.schedule)
    const pending = queue.work.pending
    const batch: Turn[] = []
    let size = 0
    for (const turn of pending) {
      if (batch.length >= queue.scheduled || batch.length >= turns || turn.sessionId !== pending[0].sessionId
        || size >= characters) break
      batch.push(turn)
      size += turn.size
    }
    const last = batch[batch.length - 1]
    let stats = queue.work.stats
    let notes = queue.work.notes.filter(note => note.expires > Date.now())
    try {
      const messages = materialize(root, batch)
      if (messages.some(m => m.current && m.role === 'user')) {
        const { learnMemory } = await import('../memory/learn')
        signal.throwIfAborted()
        notes = await learnMemory({ root, ...last, ...queue.callbacks, messages, signal, notes })
        const lastLearned = Date.now()
        stats = { lastLearned, count: countToday(stats, lastLearned) + 1 }
        queue.error = undefined
      }
    } catch (error) {
      signal.throwIfAborted()
      queue.error = memoryErrorMessage(error)
      report(queue.callbacks, error)
    }
    signal.throwIfAborted()
    const work = { pending: pending.slice(batch.length), notes, stats }
    saveMemoryWork(root, work)
    queue.work = work
    queue.scheduled -= batch.length
  }
}

function flush(root: string, queue: Queue) {
  clearTimeout(queue.timer)
  queue.scheduled = queue.work.pending.length
  queue.tail = queue.tail.then(() => drain(root, queue)).catch(error => {
    if (queue.controller.signal.aborted) return
    queue.scheduled = 0
    queue.error = memoryErrorMessage(error)
    report(queue.callbacks, error)
  })
  return queue.tail
}

function openQueue(root: string, callbacks: MemoryCallbacks): Queue {
  const existing = queues.get(root)
  const { onUsage, onResourceChange, onError } = callbacks
  if (existing) {
    existing.callbacks = { onUsage, onResourceChange, onError }
    return existing
  }
  const work = readMemoryWork(root)
  const schedule = readAISettings(root).memorySchedule ?? DEFAULT_MEMORY_SCHEDULE
  const queue: Queue = { work, schedule, callbacks: { onUsage, onResourceChange, onError }, controller: new AbortController(), tail: Promise.resolve(), scheduled: 0 }
  queues.set(root, queue)
  return queue
}

export function resumeBackgroundMemory(root: string, callbacks: MemoryCallbacks) {
  try {
    if (!readAISettings(root).backgroundMemory || queues.has(root)) return
    const queue = openQueue(root, callbacks)
    const active = queue.work.notes.filter(note => note.expires > Date.now())
    if (active.length !== queue.work.notes.length) {
      queue.work.notes = active
      saveMemoryWork(root, queue.work)
    }
    if (queue.work.pending.length) void flush(root, queue)
  } catch (error) { report(callbacks, error) }
}

export function startMemoryTurn(root: string, sessionId: string) {
  const queue = queues.get(root)
  if (!queue?.work.pending.length) return
  if (queue.schedule.onSessionChange && queue.work.pending.at(-1)?.sessionId !== sessionId) void flush(root, queue)
  else defer(root, queue)
}

function defer(root: string, queue: Queue) {
  clearTimeout(queue.timer)
  queue.timer = setTimeout(() => void flush(root, queue), limits(queue.schedule).minutes * 60_000)
  queue.timer.unref()
}

export function scheduleBackgroundMemory(options: BackgroundMemoryOptions): void {
  const { root, sessionId, requestId, fallback, messages, onUsage, onResourceChange, onError } = options
  try {
    const queue = openQueue(root, { onUsage, onResourceChange, onError })
    const pending = queue.work.pending
    const size = messages.reduce((n, m) => n + m.text.length, 0)
    const turn = { sessionId, requestId, fallback, size }
    saveMemoryWork(root, { ...queue.work, pending: [...pending, turn] })
    pending.push(turn)
    scheduleWaiting(root, queue)
  } catch (error) { report(options, error) }
}

function scheduleWaiting(root: string, queue: Queue) {
  const waiting = queue.work.pending.slice(queue.scheduled)
  if (!waiting.length) return
  const { turns, characters } = limits(queue.schedule)
  if (waiting.length >= turns || waiting.reduce((n, t) => n + t.size, 0) >= characters) void flush(root, queue)
  else defer(root, queue)
}

export function updateMemorySchedule(root: string, schedule: MemorySchedule) {
  const queue = queues.get(root)
  if (!queue) return
  queue.schedule = schedule
  scheduleWaiting(root, queue)
}

export function getMemoryStatus(root: string): MemoryStatus {
  const queue = queues.get(root)
  const stats = queue?.work.stats
  return {
    pending: queue?.work.pending.length ?? 0, running: !!queue?.scheduled, error: queue?.error,
    lastLearned: stats?.lastLearned, today: countToday(stats, Date.now()),
  }
}

export function learnNow(root: string) {
  const queue = queues.get(root)
  if (queue && !queue.scheduled && queue.work.pending.length && readAISettings(root).backgroundMemory) void flush(root, queue)
  return getMemoryStatus(root)
}

export function waitForBackgroundMemory(root: string): Promise<void> {
  const queue = queues.get(root)
  return queue ? flush(root, queue) : Promise.resolve()
}

export function cancelBackgroundMemory(root: string, discard = false): Promise<void> {
  const queue = queues.get(root)
  if (queue) {
    queues.delete(root)
    clearTimeout(queue.timer)
    queue.controller.abort()
  }
  if (discard) {
    try { saveMemoryWork(root, { pending: [], notes: [] }) }
    catch (error) {
      if (queue) report(queue.callbacks, error)
      else logError('agent.memory.discard', error)
    }
  }
  return queue?.tail ?? Promise.resolve()
}

export async function forgetSessionMemory(root: string, sessionId: string): Promise<void> {
  const queue = queues.get(root)
  const initial = queue?.work ?? readMemoryWork(root)
  if (!initial.pending.some(turn => turn.sessionId === sessionId)
    && !initial.notes.some(note => note.sessionId === sessionId)) return
  await cancelBackgroundMemory(root)
  const latest = readMemoryWork(root)
  const pending = latest.pending.filter(turn => turn.sessionId !== sessionId)
  const notes = latest.notes.filter(note => note.sessionId !== sessionId)
  saveMemoryWork(root, { ...latest, pending, notes })
  if (queue) resumeBackgroundMemory(root, queue.callbacks)
}

export async function cancelAllBackgroundMemory(): Promise<void> {
  await Promise.all(Array.from(queues.keys(), root => cancelBackgroundMemory(root)))
}
