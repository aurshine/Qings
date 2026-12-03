import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import { compactToolDetails } from '../../../../shared/tool-display'
import type { ToolPayload, ToolResult, ToolResultDetails } from '../../../../shared/tool-result'
import { create_tag } from './tool-tag'
import { toolRecovery } from './tool-recovery'

export const TOOL_RESULT_TAGS: Record<string, string> = {
  read: 'qings_read', edit: 'qings_edit', write: 'qings_write',
  move: 'qings_move', search: 'qings_search', subagent: 'qings_subagent',
}
export function toolSuccess<T>(name: string, id: string, data: T): ToolResult<T> {
  return { ok: true, tool_name: name, tool_id: id, data }
}
export function toolFailure(name: string, id: string, data: string): ToolResult<never> {
  return { ok: false, tool_name: name, tool_id: id, data }
}
const records = (value: unknown): ToolPayload[] => Array.isArray(value) ? value as ToolPayload[] : []

function diagnosticNodes(value: unknown): string[] {
  return records(value).map(item => create_tag('diagnostic', { path: item.path }, String(item.message)))
}
function errorNode(path: unknown, code: unknown, message: unknown, argument?: string): string {
  return create_tag('error', { path, code: code ?? 'IO_ERROR', argument }, String(message))
}

function resourceErrorNode(tool: string, path: unknown, code: unknown, message: unknown, argument?: string): string {
  return errorNode(path, code, `${message}\n建议：${toolRecovery(tool, String(code ?? 'IO_ERROR'))}`, argument)
}

function toolModelText(receipt: ToolResult<ToolPayload>, facts: ToolPayload = {}): string {
  const tag = Object.hasOwn(TOOL_RESULT_TAGS, receipt.tool_name) ? TOOL_RESULT_TAGS[receipt.tool_name] : undefined
  if (!tag) return create_tag('tool_not_found', { tool_name: receipt.tool_name, error: true }, String(receipt.data))
  const wrap = (lines: string[], attrs: ToolPayload = {}) => create_tag(tag, attrs, '\n' + lines.join('\n') + '\n')
  if (!receipt.ok) return wrap([errorNode(facts.path, facts.code, receipt.data)])
  const data = receipt.data
  if (receipt.tool_name === 'read') {
    const items = records(data.items)
    const failed = items.filter(item => typeof item.error === 'string').length
    return wrap(items.flatMap(item => {
      if (typeof item.error === 'string') {
        const argument = typeof item.request_index === 'number' ? `requests[${item.request_index}].path` : undefined
        return [resourceErrorNode('read', item.path, item.code, item.error, argument)]
      }
      return [create_tag('resource', { path: item.path, ...(item.pagination as ToolPayload ?? {}) }, '\n' + String(item.text ?? '') + '\n'), ...diagnosticNodes(item.diagnostics)]
    }), failed ? { succeeded: items.length - failed, failed } : {})
  }
  if (receipt.tool_name === 'subagent') return wrap([create_tag('qings_report', { agent: data.agent }, String(data.report ?? ''))])
  if (receipt.tool_name === 'search') {
    const groups = new Map<string, string[]>()
    for (const hit of records(data.hits)) {
      const path = String(hit.path)
      const group = groups.get(path) ?? []
      group.push(create_tag('hit', { line: hit.line }, String(hit.text)))
      groups.set(path, group)
    }
    const errors = records(data.errors)
    return wrap([
      ...[...groups.entries()].map(([path, hits]) => create_tag('resource', { path }, '\n' + hits.join('\n') + '\n')),
      ...errors.map(error => resourceErrorNode('search', error.path, error.code, error.message)),
    ], data.pagination as ToolPayload)
  }
  return wrap(['操作成功。', ...diagnosticNodes(data.diagnostics)])
}
export function projectToolResult(receipt: ToolResult<ToolPayload>, display?: unknown, facts?: ToolPayload): AgentToolResult<ToolResultDetails> {
  return { content: [{ type: 'text', text: toolModelText(receipt, facts) }], details: {
    receipt, display: compactToolDetails(receipt.tool_name, display ?? (receipt.ok ? receipt.data : { summary: '工具调用失败', error: receipt.data, ...facts })),
  } }
}
