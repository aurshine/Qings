import type { Agent, AgentEvent, AgentToolResult } from '@earendil-works/pi-agent-core'
import { segments } from '../../project/vfs'
import { projectResourceError } from '../tools/common/resource-projection'
import { projectToolResult, toolFailure, TOOL_RESULT_TAGS } from '../tools/common/tool-result'
import type { ToolPayload, ToolResult, ToolResultDetails } from '../../../shared/tool-result'
import { create_tag } from '../tools/common/tool-tag'

type Boundary = { processEvents(event: AgentEvent): Promise<void> }

function failureText(text: string, rootPath: string): string {
  return projectResourceError(new Error(text), { rootPath }).message
}

export function projectToolFailure(name: string, id: string, text: string, rootPath: string, available: string[], args?: ToolPayload): AgentToolResult<ToolResultDetails> {
  const facts: ToolPayload = {}
  const target = name === 'read' ? (Array.isArray(args?.requests) && args.requests.length === 1 ? args.requests[0] as ToolPayload : undefined) : args
  if (typeof target?.path === 'string') try { segments(target.path); facts.path = target.path } catch { /* Invalid addresses are not reliable facts. */ }
  if (name === 'subagent' && typeof args?.agent === 'string') facts.agent = args.agent
  const error = available.includes(name) ? failureText(text, rootPath)
    : `Tool "${name}" does not exist. Supported tools: ${available.join(', ')}. Use one of the supported tools.`
  const typed = /^(?:Error: )?\[([A-Z_]+)\] (.*)$/s.exec(error)
  if (typed) facts.code = typed[1]
  const result = projectToolResult(toolFailure(name, id, typed?.[2] ?? error), undefined, facts)
  if (!available.includes(name)) result.content = [{ type: 'text', text: create_tag('tool_not_found', { tool_name: name, error: true }, error) }]
  return result
}

/** Internal Pi 1.3.0 adapter. No copied loop; completion and native message share facts. */
export function installPiToolResultBoundary(target: Agent, rootPath: string): () => void {
  const boundary = target as unknown as Boundary
  const original = boundary.processEvents
  if (typeof original !== 'function') throw new Error('Pi tool result boundary changed; re-audit the pinned runtime')
  const agents = new WeakMap<Agent, { results: Map<string, { result: AgentToolResult<unknown>; isError: boolean }>; args: Map<string, ToolPayload> }>()
  boundary.processEvents = async function (this: Agent, event: AgentEvent) {
    let state = agents.get(this)
    if (!state) { state = { results: new Map(), args: new Map() }; agents.set(this, state) }
    const pending = state.results
    if (event.type === 'tool_execution_start') state.args.set(event.toolCallId, event.args as ToolPayload)
    if (event.type === 'tool_execution_end') {
      const available = this.state.tools.map(tool => tool.name)
      const known = Object.hasOwn(TOOL_RESULT_TAGS, event.toolName)
      const text = (event.result.content as AgentToolResult<unknown>['content']).filter(block => block.type === 'text').map(block => block.text).join('\n')
      const source = event.result.details as ToolPayload | undefined
      let projected: AgentToolResult<unknown> | undefined
      if (event.isError && (known || !available.includes(event.toolName))) {
        const failure = projectToolFailure(event.toolName, event.toolCallId, text, rootPath, available, state.args.get(event.toolCallId))
        const trace = event.toolName === 'subagent' ? (source as Partial<ToolResultDetails> | undefined)?.subagent : undefined
        if (trace) failure.details.subagent = trace
        projected = failure
      } else if (!event.isError && known && source?.receipt) {
        const receipt = source.receipt as ToolResult<ToolPayload>
        // Bridge transport IDs do not replace the native model call identity.
        projected = { ...event.result, details: { ...source, receipt: { ...receipt, tool_name: event.toolName, tool_id: event.toolCallId } } }
      }
      if (projected) {
        // The loop retains result by reference, and copies isError before message_start.
        Object.assign(event.result, projected)
        event.isError = !(projected.details as { receipt: { ok: boolean } }).receipt.ok
        pending.set(event.toolCallId, { result: event.result, isError: event.isError })
      }
    }
    if ((event.type === 'message_start' || event.type === 'message_end') && event.message.role === 'toolResult') {
      const value = pending.get(event.message.toolCallId)
      if (value) Object.assign(event.message, { content: value.result.content, details: value.result.details, isError: value.isError })
      if (event.type === 'message_end') { pending.delete(event.message.toolCallId); state.args.delete(event.message.toolCallId) }
    }
    if (event.type === 'agent_end') { pending.clear(); state.args.clear() }
    await original.call(this, event)
  }
  return () => { boundary.processEvents = original }
}
