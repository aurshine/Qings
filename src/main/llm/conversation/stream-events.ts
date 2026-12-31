import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import type { ChatAssistantMessage, ChatStreamChunk } from '../../../shared/ai-contracts'
import { getToolMetadata } from '../registry/tool-metadata'
import { toolDisplayDetails } from '../../../shared/tool-display'
import type { SubagentUpdate, ToolResultDetails } from '../../../shared/tool-result'
import { modelOutputTokensPerSecond } from '../../../shared/token-usage'

export function toolPresentation(toolName: string) {
  const metadata = getToolMetadata(toolName)
  return { toolDisplayName: metadata?.name ?? (toolName === 'subagent' ? '子 Agent' : undefined),
    toolDescription: metadata?.description ?? (toolName === 'subagent' ? '执行所选角色的独立任务' : undefined) }
}

export function sessionEventPhase(event: AgentSessionEvent): Extract<ChatStreamChunk, { type: 'phase' }>['phase'] | undefined {
  if (event.type === 'tool_execution_start') return getToolMetadata(event.toolName)?.category === 'write' ? 'modifying' : 'reading'
  if (event.type === 'turn_start') return 'waiting_model'
  if (event.type === 'message_update') {
    switch (event.assistantMessageEvent.type) {
      case 'thinking_start': return 'thinking'
      case 'text_start': return 'generating'
      case 'toolcall_start': return 'planning_tool'
    }
  }
  return undefined
}

// In Pi 1.3.0, message_end listeners run before the message is appended to the journal.
const CONTEXT_USAGE_EVENTS = new Set<AgentSessionEvent['type']>([
  'agent_start', 'turn_end', 'compaction_start', 'compaction_end', 'agent_settled',
])

export function shouldPublishContextUsage(event: AgentSessionEvent): boolean {
  return CONTEXT_USAGE_EVENTS.has(event.type)
}

/** Diagnostics have already been projected at the runtime boundary. */
export function sessionEventForDisplay(event: AgentSessionEvent): ChatStreamChunk | undefined {
  if (event.type === 'message_start' && event.message.role === 'assistant') {
    return { type: 'session_event', event: { type: 'assistant_start' } }
  }
  if (event.type === 'message_end' && event.message.role === 'assistant') {
    return { type: 'session_event', event: {
      type: 'assistant_end', failed: event.message.stopReason === 'error', outputTokensPerSecond: modelOutputTokensPerSecond(event.message),
    } }
  }
  if (event.type === 'message_update') {
    const update = event.assistantMessageEvent
    if (update.type !== 'text_delta' && update.type !== 'thinking_delta') return undefined
    return { type: 'session_event', event: { type: event.type, assistantMessageEvent: { type: update.type, delta: update.delta } } }
  }
  if (event.type === 'tool_execution_start') {
    const { type, toolName, toolCallId, args } = event
    return { type: 'session_event', event: { type, toolName, toolCallId, args: structuredClone(args) }, presentation: toolPresentation(toolName) }
  }
  if (event.type === 'tool_execution_update' && event.toolName === 'subagent') {
    const { toolCallId, partialResult } = event
    const update = partialResult.details as SubagentUpdate | undefined
    if (!update) return undefined
    if ('subagentStep' in update) return { type: 'session_event', event: { type: 'subagent_step', toolCallId, step: update.subagentStep } }
    return { type: 'session_event', event: { type: 'subagent_model', toolCallId, model: update.subagentModel } }
  }
  if (event.type === 'tool_execution_end') {
    const { type, toolCallId, isError } = event
    const result = event.result as AgentToolResult<unknown>
    const content = result.content.flatMap(block => block.type === 'text' ? [{ type: block.type, text: block.text }] : [])
    const details = structuredClone(toolDisplayDetails(result.details))
    const subagent = event.toolName === 'subagent'
      ? (result.details as ToolResultDetails | undefined)?.subagent
      : undefined
    return { type: 'session_event', event: { type, toolCallId, isError,
      result: { content, details, subagentModel: subagent?.model, subagentSteps: subagent?.steps } } }
  }
  if (event.type === 'compaction_start') return { type: 'session_event', event: { type: event.type } }
  return undefined
}

export function assistantForDisplay(message: AssistantMessage): ChatAssistantMessage {
  const { role, api, provider, model, timestamp, stopReason, usage, responseId } = message
  const content = message.content.map((block): ChatAssistantMessage['content'][number] => {
    if (block.type === 'text') return { type: block.type, text: block.text }
    if (block.type === 'thinking') return { type: block.type, thinking: block.thinking }
    return { type: block.type, id: block.id, name: block.name, arguments: structuredClone(block.arguments) }
  })
  return { role, api, provider, model, timestamp, stopReason, usage: structuredClone(usage), responseId, content }
}
