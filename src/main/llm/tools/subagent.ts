import type { TObject } from 'typebox'
import type { ToolDefinition, ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { projectToolResult, toolSuccess, type ToolPayload } from './common/tool-result'
import { projectResourceError } from './common/resource-projection'
import registerSubagent from '../subagents/upstream/index'
import { withSubagentRuntime } from '../subagents/subagent-runtime'
import { renderToolDescription } from './common/tool-description-loader'

export function createSubagentTool(options: Parameters<typeof withSubagentRuntime>[0]): ToolDefinition<TObject> | undefined {
  let tool: ToolDefinition<TObject> | undefined
  registerSubagent({ registerTool: (definition: ToolDefinition<TObject>) => { tool = definition } } as ExtensionAPI)
  if (!tool) return undefined
  const registered = tool
  return { ...registered, executionMode: 'sequential',
    description: `${registered.description}\n\n${renderToolDescription('subagent')}`,
    execute: async (id, params, signal, update, ctx) => {
      try {
        const result = await subagent(registered, options, id, params, signal, update, ctx)
        return projectToolResult(toolSuccess('subagent', id, result.details as ToolPayload))
      } catch (error) { throw projectResourceError(error, options.context) }
    },
  }
}

async function subagent(tool: ToolDefinition<TObject>, options: Parameters<typeof withSubagentRuntime>[0], ...args: Parameters<ToolDefinition<TObject>['execute']>) {
  const signal = args[2]
  return withSubagentRuntime({ ...options, signal: signal ?? options.signal }, () => tool.execute(...args))
}
