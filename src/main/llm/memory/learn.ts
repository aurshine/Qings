import { randomUUID } from 'node:crypto'
import { MAX_NOTES, type WorkingNote } from '../../project/memory-work-store'
import { openMemoryLearning, type MemoryUpdate } from '../../project/memory-learning'
import { MEMORY_ENTRY } from '../../project/project-vfs'
import type { BackgroundMemoryOptions, MemoryMessage } from '../conversation/background-memory'
import { getPromptLoader } from '../prompt-loader'
import { createMemoryExtractor } from './extractor'

const craft = {
  角色声线: '称呼、口癖、敬语、潜台词和对白节拍，区分说话者与听者',
  关系推进: '亲密度变化、误会、信任代价、情感兑现与角色主动性',
  叙事视角: '第一人称独白、吐槽、视角限制与读者信息差',
  场景演出: '动作、心理、留白、笑点、战斗节奏与情绪转折',
  分话节奏: '开篇切入、日常与主线交替、话末钩子及下一话承接',
  卷内构成: '人物弧线、伏笔与回收、规则揭示、卷末高潮和跨卷承诺',
  作品基调: '作品主题、世界观设计取向、叙事温度与读后感',
  创作协作: '作者对企划讨论、选案、成稿和修订的具体合作偏好',
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function singleLine(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit && !/[\r\n\u0000]/.test(value)
}

function source(messages: MemoryMessage[], evidence: unknown) {
  if (!singleLine(evidence, 300)) return
  return messages.findLast(m => m.current && m.role === 'user' && m.text.includes(evidence))
}

function matches(note: WorkingNote, item: Record<string, unknown>) {
  return note.dimension === item.dimension && note.scope === item.scope
}

function toUpdate(value: unknown, messages: MemoryMessage[], notes: WorkingNote[]): MemoryUpdate {
  if (!record(value)) throw new Error('缺少创作经验')
  const { path, before, after, dimension, kind, scope, evidence, priorEvidence, noteId } = value
  const current = source(messages, evidence)
  const note = notes.find(n => n.id === noteId)
  if (noteId && (!note || note.dimension !== dimension)) throw new Error('未知的短期依据')
  const turn = current?.turn ?? current?.id
  const independent = note
    ? note.requestId !== turn && note.evidence !== evidence
    : singleLine(priorEvidence, 300) && priorEvidence !== evidence && messages.some(m =>
      m.current && m.role === 'user' && (m.turn ?? m.id) !== turn && m.text.includes(priorEvidence))
  if (!singleLine(dimension, 12) || !Object.hasOwn(craft, dimension)
    || (kind !== '要求' && kind !== '偏好' && kind !== '观察')
    || !singleLine(scope, 80) || !singleLine(after, 400)
    || typeof path !== 'string' || typeof before !== 'string' || !!path !== !!before
    || !singleLine(evidence, 300) || !current
    || (kind === '观察' && (before || !independent || (note && !matches(note, value))))) {
    throw new Error('创作经验缺少适用范围或有效作者依据')
  }
  if (before && !['要求', '偏好', '观察'].some(label => before.startsWith(`- 【${label} · ${dimension} · `))) {
    throw new Error('后台只能更正同一维度的结构化创作经验')
  }
  return {
    path: path || '/memory/' + dimension + '.md', before, evidence,
    after: `- 【${kind} · ${dimension} · ${scope}】${after}`,
  }
}

function reflect(options: BackgroundMemoryOptions, notes: WorkingNote[], edits: unknown[], hold: unknown[], drop: unknown[]) {
  const removed = new Set<string>()
  for (const item of drop) {
    if (!record(item) || !source(options.messages, item.evidence)
      || !notes.some(note => note.id === item.noteId)) throw new Error('撤销短期判断缺少作者依据')
    removed.add(String(item.noteId))
  }
  for (const edit of edits) {
    if (!record(edit)) continue
    for (const note of notes) {
      if (note.id === edit.noteId || matches(note, edit)) removed.add(note.id)
    }
  }
  const fresh: WorkingNote[] = []
  for (const item of hold) {
    if (!record(item)) throw new Error('无效的短期判断')
    const { dimension, scope, hypothesis, evidence, noteId } = item
    const message = source(options.messages, evidence)
    if (!singleLine(dimension, 12) || !Object.hasOwn(craft, dimension) || !singleLine(scope, 80)
      || !singleLine(hypothesis, 240) || !singleLine(evidence, 300) || !message) throw new Error('短期判断缺少作者依据')
    const old = notes.find(n => noteId ? n.id === noteId : matches(n, item))
    if (noteId && (!old || old.dimension !== dimension)) throw new Error('未知的短期判断')
    if (old && (removed.has(old.id) || old.evidence === evidence)) continue
    if (fresh.some(n => matches(n, item)) || edits.some(e => record(e) && e.dimension === dimension && e.scope === scope)) continue
    if (old) removed.add(old.id)
    fresh.push({
      id: old?.id ?? randomUUID(), dimension, scope, hypothesis, evidence,
      sessionId: options.sessionId, requestId: message.turn ?? message.id,
      expires: Date.now() + 30 * 86400_000, remaining: 6,
    })
  }
  const kept = notes.filter(n => !removed.has(n.id) && n.remaining > 1)
    .map(n => ({ ...n, remaining: n.remaining - 1 }))
  return [...kept, ...fresh].slice(-MAX_NOTES)
}

export async function learnMemory(options: BackgroundMemoryOptions & { signal: AbortSignal; notes?: WorkingNote[] }): Promise<WorkingNote[]> {
  const notes = (options.notes ?? []).filter(note => note.expires > Date.now() && note.remaining > 0)
  const { root, fallback, onUsage, messages } = options
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(90_000)])
  const memory = await openMemoryLearning(root, signal)
  const instructions = await getPromptLoader().resolvePrompt('memory-agent', {
    dimensions: Object.entries(craft).map(([name, details]) => '- ' + name + '：' + details).join('\n'),
  })
  const extract = createMemoryExtractor(root, fallback, signal, onUsage)
  const working = notes.map(({ id, dimension, scope, hypothesis, evidence }) => ({ id, dimension, scope, hypothesis, evidence }))
  const context = { brief: memory.brief, topics: memory.topics, working }
  const documents = new Map<string, string>()
  for (let pass = 0; pass < 2; pass++) {
    const plan = await extract(instructions, messages, pass ? { ...context, documents: Object.fromEntries(documents) } : context)
    signal.throwIfAborted()
    if (!record(plan) || !Array.isArray(plan.read) || !Array.isArray(plan.edits)
      || plan.edits.length > 4 || (plan.read.length && plan.edits.length)) throw new Error('无效的记忆提取计划')
    const { hold = [], drop = [] } = plan
    if (!Array.isArray(hold) || !Array.isArray(drop) || hold.length + plan.edits.length > 4
      || drop.length > MAX_NOTES || (plan.read.length && (hold.length || drop.length))) throw new Error('无效的短期记忆计划')
    const updates = plan.edits.map(item => toUpdate(item, messages, notes))
    const needed = new Set<string>(plan.read)
    for (const edit of updates) {
      if (edit.before && edit.path !== MEMORY_ENTRY && !memory.topics.includes(edit.path)) throw new Error('无法更正未知专题')
      if (memory.topics.includes(edit.path) && !documents.has(edit.path)) needed.add(edit.path)
    }
    if (needed.size) {
      if (pass || needed.size > 3) throw new Error('记忆专题读取超过范围')
      let remaining = 16_000
      for (const path of needed) {
        if (!memory.topics.includes(path)) throw new Error('只能读取已有记忆专题')
        const content = await memory.read(path)
        remaining -= content.length
        if (remaining < 0) throw new Error('相关记忆过长，请拆分专题')
        documents.set(path, content)
      }
      continue
    }
    const next = reflect(options, notes, plan.edits, hold, drop)
    const index = new Map<string, MemoryUpdate>()
    for (const { path, evidence } of updates) {
      if (path !== MEMORY_ENTRY && !memory.brief.includes(path)) {
        index.set(path, { path: MEMORY_ENTRY, before: '', after: '- ' + path, evidence })
      }
    }
    if (updates.length) {
      const change = await memory.commit([...updates, ...index.values()])
      if (change) options.onResourceChange(change)
    }
    return next
  }
  throw new Error('记忆分析未完成')
}
