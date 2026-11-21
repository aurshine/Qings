import type { AgentToolResult } from '@earendil-works/pi-agent-core'

/** Structured domain payload; the registry owns call receipts and projections. */
export function resourceResult(payload: Record<string, unknown>): AgentToolResult<Record<string, unknown>> {
  return { content: [], details: payload }
}
