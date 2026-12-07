import { Type, type TObject } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import { parseSchema } from '../../../shared/pi-schema'
import { createProjectTools } from '../registry/tool-registry'
import { runSubagent, type SubagentRunOptions } from '../subagents/subagent-runtime'
import { projectToolResult, toolSuccess } from './common/tool-result'
import { projectResourceError } from './common/resource-projection'
import { renderToolDescription } from './common/tool-description-loader'
import type { AiToolExecutionContext } from './common/tool-context'

const parameters = Type.Object({
  task: Type.String({ minLength: 1, description: '独立任务的目标、范围、必要材料和交付要求。用完整虚拟路径指明要读的文件。' }),
}, { additionalProperties: false })

export function createSubagentTool({ context, tools, ...options }: Omit<SubagentRunOptions, 'read'> & {
  context: AiToolExecutionContext
  tools: ToolDefinition<TObject>[]
}): ToolDefinition<TObject> {
  const read = tools.some(tool => tool.name === 'read') ? createProjectTools({
    rootPath: options.root, resourceAccess: context.resourceAccess, workspaceReadPaths: context.workspaceReadPaths,
  }, ['read'])[0] : undefined
  const childRead: AgentTool<TObject> | undefined = read && {
    ...read,
    execute: (id, args, signal, update) => read.execute(id, args, signal, update, undefined!),
  }

  return { name: 'subagent', label: '子 Agent', description: renderToolDescription('subagent'), parameters,
    executionMode: 'sequential',
    async execute(id, args, signal, update) {
      const { task } = parseSchema(parameters, args)
      if (!task.trim()) throw new Error('子任务内容不能为空')
      const { trace, report, error } = await runSubagent({ ...options, read: childRead }, task, signal,
        details => update?.({ content: [], details }))
      if (error !== undefined) {
        const diagnostic = projectResourceError(new Error(error), context).message
        const text = report ? diagnostic + '\n\n阶段报告：\n' + report : diagnostic
        return { isError: true, content: [{ type: 'text', text }], details: { subagent: trace } }
      }
      const result = projectToolResult(toolSuccess('subagent', id, { report }))
      return { ...result, details: { ...result.details, subagent: trace } }
    },
  }
}
