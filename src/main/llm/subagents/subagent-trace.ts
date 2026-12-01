import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { SubagentStep } from '../../../shared/app-contracts'
import { toolDisplayDetails } from '../../../shared/tool-display'
import type { SubagentTrace, ToolPayload, ToolResultDetails } from '../../../shared/tool-result'

export function recordSubagentTool(
  trace: SubagentTrace,
  event: Extract<AgentSessionEvent, { type: 'tool_execution_start' | 'tool_execution_end' }>,
): SubagentStep | undefined {
  if (event.type === 'tool_execution_start') {
    const step: SubagentStep = { id: 'tool:' + event.toolCallId, role: 'tool', toolCallId: event.toolCallId,
      toolName: event.toolName, status: 'running', input: event.args as ToolPayload, timestamp: Date.now() }
    trace.steps.push(step)
    return step
  }
  const index = trace.steps.findIndex(step => step.role === 'tool' && step.toolCallId === event.toolCallId)
  const step = trace.steps[index]
  if (step?.role !== 'tool') return
  const result = event.result as AgentToolResult<Partial<ToolResultDetails>>
  const details = toolDisplayDetails(result.details) as { error?: string } | undefined
  const error = event.isError ? details?.error ?? result.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') : undefined
  const receipt = result.details?.receipt
  if (receipt?.ok && receipt.tool_name === 'read' && Array.isArray(receipt.data.items)) {
    trace.reads.push({ toolCallId: event.toolCallId, items: receipt.data.items.map(item =>
      typeof item?.text === 'string' && typeof item.error !== 'string' ? item.text : null) })
  }
  const completed: SubagentStep = { ...step, status: event.isError ? 'error' : 'success',
    ...(error === undefined ? {} : { error }), ...(details === undefined ? {} : { displayDetails: JSON.stringify(details) }) }
  trace.steps[index] = completed
  return completed
}
