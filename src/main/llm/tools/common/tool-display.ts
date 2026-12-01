import type { ResourceChange as ResourceChangedPayload } from '../../../../shared/project-ref'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import { projectToolResult, toolSuccess } from './tool-result'
import type { ToolPayload } from '../../../../shared/tool-result'

type RecordValue = Record<string, unknown>
type Presenter = (data: RecordValue) => RecordValue
const named = (value: RecordValue) => String(value.destination ?? value.path ?? '资源')
const writeSummary = (verb: string): Presenter => data => ({ summary: verb + named(data), ...data })
const readSummary: Presenter = data => {
  const items = data.items as RecordValue[]
  const failed = items.filter(item => typeof item.error === 'string').length
  return { summary: `资源读取结束：${items.length - failed} 项成功，${failed} 项失败`, ...data }
}
export const TOOL_PRESENTERS: Record<string, Presenter> = {
  read: readSummary,
  edit: writeSummary('已修改资源：'),
  write: writeSummary('已写入资源：'),
  move: writeSummary('已移动资源：'),
  search: data => ({ summary: '已搜索授权资源', ...data }),
}
export function presentToolResult(
  toolName: string, toolId: string, executed: AgentToolResult<unknown>,
  changes: ResourceChangedPayload[],
): AgentToolResult<unknown> {
  const { changed, ...data } = executed.details as ToolPayload
  const presentation = TOOL_PRESENTERS[toolName](data)
  if (changed === false) presentation.summary = '资源无需修改：' + named(data)
  const display = {
    ...presentation,
    ...(typeof changed === 'boolean' ? { changed } : {}),
    ...(changes.length ? { completed_changes: changes } : {}),
  }
  return projectToolResult(toolSuccess(toolName, toolId, data), display)
}
