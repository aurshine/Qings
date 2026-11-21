import type { Model, ModelThinkingLevel, Context, AssistantMessageEvent } from '@earendil-works/pi-ai'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { Tool } from '@earendil-works/pi-ai'

export interface SubagentInit { model: Model<any>; tools: Tool[] }
export type SubagentRequest =
  | { type: 'model'; id: string; context: Context; maxTokens?: number; reasoningEffort?: ModelThinkingLevel }
  | { type: 'tool'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'cancel'; id: string }
export type SubagentReply =
  | { type: 'model-event'; id: string; event: AssistantMessageEvent }
  | { type: 'tool-result'; id: string; result?: AgentToolResult<unknown>; error?: string }
