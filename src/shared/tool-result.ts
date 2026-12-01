import type { SubagentStep } from './app-contracts'

export type ToolPayload = Record<string, unknown>
export type ToolResult<T> =
  | { ok: true; tool_name: string; tool_id: string; data: T }
  | { ok: false; tool_name: string; tool_id: string; data: string }

/** Saved with the parent tool result. Only steps are projected to the timeline. */
export interface SubagentTrace {
  steps: SubagentStep[]
  reads: Array<{ toolCallId: string; items: Array<string | null> }>
}

export interface ToolResultDetails {
  receipt: ToolResult<ToolPayload>
  display: unknown
  subagent?: SubagentTrace
}
