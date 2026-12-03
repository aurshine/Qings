import type { Agent, AgentEvent, AgentToolResult } from '@earendil-works/pi-agent-core'
import { segments } from '../../project/vfs'
import { projectResourceError } from '../tools/common/resource-projection'
import { projectToolResult, toolFailure, TOOL_RESULT_TAGS } from '../tools/common/tool-result'
import { toolRecovery } from '../tools/common/tool-recovery'
import type { ToolPayload, ToolResult, ToolResultDetails } from '../../../shared/tool-result'
import { create_tag } from '../tools/common/tool-tag'

type Boundary = { processEvents(event: AgentEvent): Promise<void> }

function failureText(text: string, rootPath: string): string {
  return projectResourceError(new Error(text), { rootPath }).message
}

function parameterDescription(schema: ToolPayload | undefined, path: string): string | undefined {
  for (const part of path.split('.')) {
    if (!schema) break
    const properties = schema.properties as ToolPayload | undefined
    schema = /^\d+$/.test(part) ? schema.items as ToolPayload | undefined
      : properties && Object.hasOwn(properties, part) ? properties[part] as ToolPayload : undefined
  }
  return typeof schema?.description === 'string' ? schema.description : undefined
}

export function projectToolFailure(name: string, id: string, text: string, rootPath: string, available: string[], args?: ToolPayload,
  admission?: { beforeExecution: boolean; parameters?: ToolPayload }): AgentToolResult<ToolResultDetails> {
  const facts: ToolPayload = {}
  const target = name === 'read' ? (Array.isArray(args?.requests) && args.requests.length === 1 ? args.requests[0] as ToolPayload : undefined) : args
  if (typeof target?.path === 'string') {
    try { segments(target.path); facts.path = failureText(target.path, rootPath) } catch { /* Invalid addresses are not reliable facts. */ }
  }
  if (name === 'subagent' && typeof args?.agent === 'string') facts.agent = failureText(args.agent, rootPath)
  const availableHere = available.includes(name)
  const raw = text.replace(/^Error: /, '')
  let reason = raw
  let code = 'TOOL_EXECUTION_FAILED'
  let suggestion: string | undefined
  let notExecuted = admission?.beforeExecution
  if (!availableHere) {
    code = 'TOOL_NOT_FOUND'
    reason = `Tool "${name}" does not exist in this session. Supported tools: ${available.join(', ')}.`
    suggestion = available.length ? '从当前可用工具中选择符合任务目标的工具；缺少所需能力时，说明当前会话的限制。' : '当前会话没有可用工具。请说明需要的能力，并基于已有信息继续。'
    notExecuted = true
  } else if (notExecuted && raw.startsWith(`Validation failed for tool "${name}":\n`)) {
    code = 'INVALID_ARGUMENTS'
    const issues = raw.split('\n\nReceived arguments:\n', 1)[0].split('\n').slice(1)
    const fields = new Set(issues.flatMap(issue => /^  - ([a-zA-Z0-9_.]+):/.exec(issue)?.[1] ?? []))
    const constraints = [...fields].flatMap(field => {
      const description = parameterDescription(admission?.parameters, field)
      return description ? [`${field}：${description}`] : []
    })
    reason = '工具参数校验失败\n' + [...new Set(issues)].join('\n').slice(0, 2000)
    suggestion = ['按工具参数定义修正上述字段，再完整提交参数。', ...constraints].join('\n')
  } else if (notExecuted && raw.startsWith(`Invalid arguments for tool "${name}":`)) {
    code = 'INVALID_ARGUMENTS'
    reason = '工具参数无法解析为完整的 JSON。'
    suggestion = '重新提交完整的 JSON 参数对象，检查括号、引号和转义。'
  } else if (notExecuted && raw.startsWith(`Tool call "${name}" was not executed:`) && raw.includes('output token limit')) {
    code = 'ARGUMENTS_TRUNCATED'
    suggestion = '重新提交完整参数。若文本过长，优先缩小单次编辑范围；覆盖写入仍须提供完整目标内容。'
  } else if (raw === 'Operation aborted') {
    code = 'CANCELLED'
  } else {
    const typed = /^\[([A-Z_]+)\] (.*)$/s.exec(raw)
    code = typed?.[1] ?? (notExecuted ? 'TOOL_BLOCKED' : code)
    reason = typed?.[2] ?? raw
    if (code === 'TOOL_BLOCKED') suggestion = '按拦截原因检查调用条件和授权；若条件未满足，请说明阻塞并使用已获准的操作。'
  }
  if (!notExecuted && raw.includes('\n已完成资源变更：\n')) {
    suggestion = '先读取已完成变更的资源并核对当前状态，再处理尚未完成的部分。避免重复写入或移动。'
  }
  facts.code = code
  const error = failureText([
    reason.trim() || '工具调用失败，未提供具体原因。',
    ...(notExecuted ? ['本次调用未执行。'] : []),
    '建议：' + (suggestion ?? toolRecovery(name, code)),
  ].join('\n'), rootPath)
  const result = projectToolResult(toolFailure(name, id, error), undefined, facts)
  if (!availableHere) result.content = [{ type: 'text', text: create_tag('tool_not_found', { tool_name: name, code, error: true }, error) }]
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
        const definition = this.state.tools.find(tool => tool.name === event.toolName)
        const failure = projectToolFailure(event.toolName, event.toolCallId, text, rootPath, available, state.args.get(event.toolCallId), {
          beforeExecution: event.durationMs === undefined, parameters: definition?.parameters,
        })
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
