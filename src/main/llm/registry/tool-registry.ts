import { createReadTool } from '../tools/read'
import { createEditTool } from '../tools/edit'
import { createWriteTool } from '../tools/write'
import { createMoveTool } from '../tools/move'
import { projectResourceError } from '../tools/common/resource-projection'
import type { TObject } from 'typebox'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { AiToolExecutionContext } from '../tools/common/tool-context'
import { createResourceSearchTool } from '../tools/search'
import { TOOL_PRESENTERS, presentToolResult } from '../tools/common/tool-display'
import { canAccessResource } from '../runtime/runtime-config'
import { getToolConfiguration, getToolMetadata } from './tool-metadata'
import { logError, describeToolArgs } from '../../desktop/debug-log'
export { initializeToolRegistryConfiguration, getToolCatalog, getToolMetadata } from './tool-metadata'

interface ToolImplementationRegistry {
  require(ids: readonly string[]): ToolDefinition<TObject>[]
}
function createToolImplementationRegistry(implementations: readonly ToolDefinition<TObject>[]): ToolImplementationRegistry {
  const byName = new Map<string, ToolDefinition<TObject>>()
  for (const tool of implementations) {
    if (byName.has(tool.name)) throw new Error('Tool 实现注册重名：' + tool.name)
    byName.set(tool.name, tool)
  }
  return {
    require(ids) {
      return ids.map(id => {
        const tool = byName.get(id)
        if (!tool) throw new Error('Tool 配置已启用但缺少实现：' + id)
        return tool
      })
    },
  }
}

/** Bind project permissions and presentation to official tools. Pi validates and executes them. */
export function createProjectTools(context: AiToolExecutionContext, toolIds?: string[]): ToolDefinition<TObject>[] {
  const changes = new AsyncLocalStorage<import('../../../shared/project-ref').ResourceChange[]>()
  const bound = { ...context, ...(context.sendResourceChanged ? { sendResourceChanged: (payload: import('../../../shared/project-ref').ResourceChange) => {
    changes.getStore()?.push({ ...payload }); context.sendResourceChanged!(payload)
  } } : {}) }
  const implementations = createToolImplementationRegistry([createReadTool(bound), createEditTool(bound), createWriteTool(bound), createMoveTool(bound), createResourceSearchTool(bound)])
  const configured = getToolConfiguration().tools.filter(tool => tool.enabled)
  const tools = implementations.require(configured.map(tool => tool.id))
  return tools.filter(tool => {
    const metadata = getToolMetadata(tool.name), operation = metadata?.category === 'write' ? 'write' : 'read'
    const memoryAllowed = context.memoryAccess === 'write' || (operation === 'read' && context.memoryAccess === 'read')
    const searchAllowed = (['workspace', 'plot', 'skills'] as const).some(scope => canAccessResource(context.resourceAccess, scope, 'read') && (!context.resourceSearchScopes || context.resourceSearchScopes.includes(scope)))
      || (memoryAllowed && (!context.resourceSearchScopes || context.resourceSearchScopes.includes('memory')))
    return !!context.rootPath
      && (tool.name !== 'search' || searchAllowed)
      && (toolIds ? toolIds.includes(tool.name) : metadata?.visibility === 'public')
      && (!metadata?.scopes?.length || metadata.scopes.some(scope => canAccessResource(context.resourceAccess, scope, operation))
        || memoryAllowed)
      && (operation !== 'write' || !!context.sendResourceChanged)
  }).map(tool => {
    if (!Object.hasOwn(TOOL_PRESENTERS, tool.name)) throw new Error('Tool 缺少执行详情展示：' + tool.name)
    return { ...tool, ...(getToolMetadata(tool.name)?.category === 'write' ? { executionMode: 'sequential' as const } : {}),
      async execute(id, args, signal, update, ctx) {
        signal?.throwIfAborted(); context.signal?.throwIfAborted()
        const completed: import('../../../shared/project-ref').ResourceChange[] = []
        try {
          const result = await changes.run(completed, () => tool.execute(id, args, signal, update, ctx))
          return presentToolResult(tool.name, id, result, completed)
        } catch (error) {
          logError('agent.tool.execute', error, { tool: tool.name, args: describeToolArgs(args) })
          const diagnostic = projectResourceError(error, context)
          if (completed.length) throw new Error(diagnostic.message + '\n已完成资源变更：\n' + completed.map(change => `${change.kind}: ${change.path}`).join('\n'))
          throw diagnostic
        }
      },
    }
  })
}
