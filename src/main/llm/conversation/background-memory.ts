import { DEFAULT_MEMORY_SCHEDULE, MEMORY_PRESETS, type MemorySchedule } from '../../../shared/ai-settings'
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

function turnMessages(entries: Branch, mode: 'authors' | 'current' | 'prior'): MemoryMessage[] {
  const current = mode !== 'prior'
  let metadata: InputMetadata | undefined
  const messages: MemoryMessage[] = []
  let available = current ? 12_000 : 6_000
  for (const entry of entries) {
    if (entry.type === 'custom' && entry.customType === 'qings.input') metadata = entry.data as InputMetadata
    if (entry.type !== 'message') continue
    const { role } = entry.message
    if (role !== 'user' && (mode === 'authors' || role !== 'assistant')) continue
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

// Only author input contributes to the trigger. Drafts and replies are read at analysis time.
export function memoryInputSize(root: string, manager: SessionManager, requestId: string): number {
  if (!readAISettings(root).backgroundMemory) return 0
  const branch = manager.getBranch()
  const start = branch.findLastIndex(entry => entry.type === 'custom' && entry.customType === 'qings.run') + 1
  const entries = branch.slice(start)
  const input = entries.findIndex(entry => entry.type === 'custom' && entry.customType === 'qings.input'
    && (entry.data as InputMetadata).requestId === requestId)
  if (input < 0) return 0
  return turnMessages(entries.slice(input), 'authors').reduce((size, message) => size + message.text.length, 0)
}

export type MemoryCallbacks = Pick<BackgroundMemoryOptions, 'onUsage' | 'onError' | 'onResourceChange'>
type Turn = MemoryWork['pending'][number]
interface Queue {
  schedule: MemorySchedule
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
  const wanted = new Set(turns.map(turn => turn.requestId))
  let previous: { id: string; start: number; end: number } | undefined
  const inputs = new Map<string, number>()
  for (const [end, entry] of branch.entries()) {
    if (entry.type !== 'custom') continue
    if (entry.customType === 'qings.input') {
      const id = (entry.data as InputMetadata).requestId
      if (!inputs.has(id)) inputs.set(id, end)
    }
    if (entry.customType !== 'qings.run') continue
    const run = entry.data as { requestId: string; status: string; memoryContext?: boolean }
    const id = run.requestId
    const start = inputs.get(id)
    inputs.clear()
    if (start === undefined || run.status !== 'completed' || !run.memoryContext) {
      previous = undefined
      continue
    }
    if (wanted.has(id)) {
      const current = turnMessages(branch.slice(start, end), 'current')
      // A reply produced after the feedback cannot be evidence for that feedback.
      current.splice(current.findLastIndex(message => message.role === 'user') + 1)
      if (current.length && previous) {
        const prior = turnMessages(branch.slice(previous.start, previous.end), 'prior')
        appendDraft(root, previous.id, prior)
        for (const m of prior) if (!messages.has(m.id)) messages.set(m.id, { ...m, turn: previous.id })
      }
      for (const m of current) messages.set(m.id, { ...m, turn: id })
    }
    previous = { id, start, end }
  }
  return [...messages.values()]
}

async function drain(root: string, queue: Queue) {
  const { signal } = queue.controller
  while (queue.scheduled && !signal.aborted && readAISettings(root).backgroundMemory) {
    const { turns, characters } = MEMORY_PRESETS[queue.schedule.frequency]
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
    let notes = queue.work.notes.filter(note => note.expires > Date.now())
    try {
      const messages = materialize(root, batch)
      if (messages.some(m => m.current && m.role === 'user')) {
        const { learnMemory } = await import('../memory/learn')
        signal.throwIfAborted()
        notes = await learnMemory({ root, ...last, ...queue.callbacks, messages, signal, notes })
      }
    } catch (error) {
      signal.throwIfAborted()
      report(queue.callbacks, error)
    }
    signal.throwIfAborted()
    const work = { pending: pending.slice(batch.length), notes }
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
  if (queue.work.pending.at(-1)?.sessionId !== sessionId) void flush(root, queue)
  else defer(root, queue)
}

function defer(root: string, queue: Queue) {
  clearTimeout(queue.timer)
  queue.timer = setTimeout(() => void flush(root, queue), MEMORY_PRESETS[queue.schedule.frequency].minutes * 60_000)
  queue.timer.unref()
}

export function scheduleBackgroundMemory(options: Omit<BackgroundMemoryOptions, 'messages'> & { size: number }): void {
  const { root, sessionId, requestId, fallback, size, onUsage, onResourceChange, onError } = options
  try {
    const queue = openQueue(root, { onUsage, onResourceChange, onError })
    const pending = queue.work.pending
    const turn = { sessionId, requestId, fallback, size }
    saveMemoryWork(root, { ...queue.work, pending: [...pending, turn] })
    pending.push(turn)
    scheduleWaiting(root, queue)
  } catch (error) { report(options, error) }
}

function scheduleWaiting(root: string, queue: Queue) {
  const waiting = queue.work.pending.slice(queue.scheduled)
  if (!waiting.length) return
  const { turns, characters } = MEMORY_PRESETS[queue.schedule.frequency]
  if (waiting.length >= turns || waiting.reduce((n, t) => n + t.size, 0) >= characters) void flush(root, queue)
  else defer(root, queue)
}

export function updateMemorySchedule(root: string, schedule: MemorySchedule) {
  const queue = queues.get(root)
  if (!queue) return
  queue.schedule = schedule
  scheduleWaiting(root, queue)
}

export function learnNow(root: string) {
  const queue = queues.get(root)
  if (!queue?.work.pending.length || !readAISettings(root).backgroundMemory) return 'empty'
  if (queue.scheduled) return 'busy'
  void flush(root, queue)
  return 'started'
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
