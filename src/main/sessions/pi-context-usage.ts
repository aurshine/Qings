import { getLatestCompactionEntry, calculateContextTokens, estimateTokens, type SessionManager } from '@earendil-works/pi-coding-agent'
import { getCurrentSystemMessage } from '@earendil-works/pi-ai'
import type { ContextBreakdown } from '../../shared/ai-contracts'

/** Replay the selected branch, including section replacements and tool removals.
 * These are independent local estimates, not a partition of provider-reported tokens.
 * Skill bodies read/expanded into messages remain conversation context.
 */
export function estimateContextBreakdown(messages: Parameters<typeof getCurrentSystemMessage>[0]): ContextBreakdown | undefined {
  const system = getCurrentSystemMessage(messages)
  if (!system) return undefined
  const { skills, tools, ...sections } = system.sections ?? {}
  return {
    systemPrompt: estimateTokens({ ...system, sections, toolsAdded: undefined }),
    toolDescriptions: estimateTokens({ role: 'system', content: tools ?? '', toolsAdded: system.toolsAdded, timestamp: 0 }),
    skillDescriptions: estimateTokens({ role: 'system', content: skills ?? '', timestamp: 0 }),
  }
}

// Pi 1.3.0 does not publicly export its projection estimator. Use the installed
// canonical implementation, as with ModelConfig, rather than a second tokenizer.
const nativeEstimator = () => import(new URL('./core/compaction/compaction.js', import.meta.resolve('@earendil-works/pi-coding-agent')).href) as Promise<typeof import('../../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction')>

/** Mirror AgentSession's unknown-after-compaction contract for reopened sessions. */
export async function projectContextUsage(manager: SessionManager) {
  const projection = manager.buildSessionProjection()
  const usage = { contextTokens: null as number | null, contextBreakdown: estimateContextBreakdown(projection.messages) }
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
