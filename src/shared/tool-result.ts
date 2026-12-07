import type { SubagentStep } from './app-contracts'
import type { ProjectModelRef } from './model-catalog'

export type ToolPayload = Record<string, unknown>
export type ToolResult<T> =
  | { ok: true; tool_name: string; tool_id: string; data: T }
  | { ok: false; tool_name: string; tool_id: string; data: string }

/** Saved with the parent tool result. Read bodies are loaded on demand. */
export interface SubagentTrace {
  /** Model that produced the completed task report. */
  model?: ProjectModelRef
  steps: SubagentStep[]
  reads: Array<{ toolCallId: string; items: Array<string | null> }>
}

export type SubagentUpdate = { subagentStep: SubagentStep } | { subagentModel: ProjectModelRef }

export interface ToolResultDetails {
  receipt: ToolResult<ToolPayload>
  display: unknown
  subagent?: SubagentTrace
}
