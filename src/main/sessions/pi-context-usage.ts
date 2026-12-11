import { getLatestCompactionEntry, calculateContextTokens, type SessionManager } from '@earendil-works/pi-coding-agent'
import { getCurrentSystemMessage, getSystemMessageText } from '@earendil-works/pi-ai'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { ContextBreakdown, ContextUsage } from '../../shared/ai-contracts'
import type { ProjectModelRef } from '../../shared/model-catalog'
import { displayTokenTotals } from '../../shared/token-usage'
import { sha256Hex } from '../desktop/content-hash'

type Messages = Parameters<typeof getCurrentSystemMessage>[0]
type SystemMessage = NonNullable<ReturnType<typeof getCurrentSystemMessage>>
const CONTEXT_BREAKDOWN_ENTRY = 'qings.context_breakdown'

interface RecordedBreakdown { fingerprint: string; model: ProjectModelRef; breakdown: ContextBreakdown }

function systemFingerprint(system: SystemMessage): string {
  return sha256Hex(JSON.stringify([system.content, system.sections, system.toolsAdded]))
}

export function contextSystemFingerprint(messages: Messages): string | undefined {
  const system = getCurrentSystemMessage(messages)
  return system && systemFingerprint(system)
}

function recordedBreakdown(manager: SessionManager, fingerprint: string, model: ProjectModelRef | undefined) {
  if (!model) return undefined
  for (const entry of manager.getBranch().slice().reverse()) {
    if (entry.type !== 'custom' || entry.customType !== CONTEXT_BREAKDOWN_ENTRY) continue
    const data = entry.data as Partial<RecordedBreakdown> | null
    if (data?.fingerprint !== fingerprint || data.model?.provider !== model.provider || data.model.model !== model.model) continue
    const breakdown = data.breakdown
    if (breakdown?.source === 'api' && Number.isSafeInteger(breakdown.systemPrompt) && breakdown.systemPrompt >= 0
      && Number.isSafeInteger(breakdown.toolDefinitions) && breakdown.toolDefinitions >= 0) return breakdown
  }
  return undefined
}

export function recordContextBreakdown(manager: SessionManager, sample: RecordedBreakdown): boolean {
  if (contextSystemFingerprint(manager.buildSessionProjection().messages) !== sample.fingerprint) return false
  const previous = recordedBreakdown(manager, sample.fingerprint, sample.model)
  if (previous?.systemPrompt === sample.breakdown.systemPrompt && previous.toolDefinitions === sample.breakdown.toolDefinitions) return false
  manager.appendCustomEntry(CONTEXT_BREAKDOWN_ENTRY, sample)
  return true
}

export function contextPresentation(manager: SessionManager, messages: readonly AgentMessage[]): ContextUsage {
  const assistant = messages.findLast(message => message.role === 'assistant'
    && message.stopReason !== 'aborted' && message.stopReason !== 'error' && calculateContextTokens(message.usage) > 0)
  const contextModel = assistant?.role === 'assistant' ? { provider: assistant.provider, model: assistant.model } : undefined
  const input = assistant?.role === 'assistant' ? displayTokenTotals(assistant.usage).prompt_tokens : 0
  const system = getCurrentSystemMessage(messages)
  let contextBreakdown = system && recordedBreakdown(manager, systemFingerprint(system), contextModel)
  if (system && !contextBreakdown) {
    const { tools, ...sections } = system.sections ?? {}
    const text = getSystemMessageText({ ...system, sections })
    const declarations = system.toolsAdded ? JSON.stringify(system.toolsAdded) : ''
    // Approximate multilingual text by UTF-8 size when the model has no count endpoint.
    contextBreakdown = { source: 'estimate', systemPrompt: Math.ceil(Buffer.byteLength(text) / 4),
      toolDefinitions: Math.ceil(Buffer.byteLength((tools ?? '') + declarations) / 4) }
  }
  return { contextModel, lastInputTokens: input > 0 ? input : undefined, contextBreakdown }
}

// Pi 1.3.0 does not publicly export its projection estimator. Use the installed
// canonical implementation, as with ModelConfig, rather than a second tokenizer.
const nativeEstimator = () => import(new URL('./core/compaction/compaction.js', import.meta.resolve('@earendil-works/pi-coding-agent')).href) as Promise<typeof import('../../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction')>

/** Mirror AgentSession's unknown-after-compaction contract for reopened sessions. */
export async function projectContextUsage(manager: SessionManager) {
  const projection = manager.buildSessionProjection()
  const usage = { ...contextPresentation(manager, projection.messages), contextTokens: null as number | null }
  if (!projection.messages.length) return usage
  const branch = manager.getBranch()
  const compaction = getLatestCompactionEntry(branch)
  if (compaction) {
    const assistants = new Set(projection.entries.flatMap(entry => entry.messages.some(message =>
      message.role === 'assistant' && message.stopReason !== 'aborted' && message.stopReason !== 'error' && calculateContextTokens(message.usage) > 0
    ) ? [entry.sourceEntry.id] : []))
    if (!branch.slice(branch.indexOf(compaction) + 1).some(entry => assistants.has(entry.id))) return usage
  }
  const { estimateProjectedContextTokens } = await nativeEstimator()
  usage.contextTokens = estimateProjectedContextTokens(projection, branch).tokens
  return usage
}
