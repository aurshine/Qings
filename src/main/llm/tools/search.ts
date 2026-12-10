import { Type, type TObject } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { searchProject } from '../../project/search/project-search-service'
import type { AiToolExecutionContext } from './common/tool-context'
import { prepareToolInput } from './common/tool-preflight'
import { accessVfs, parseReadTarget, RESOURCE_PATH_DESCRIPTION, resourceScopes } from './common/vfs-access'
import { resourceResult } from './common/resource-result'
import { renderToolDescription } from './common/tool-description-loader'

const searchSchema = Type.Object({
  path: Type.String({ minLength: 1, description: `${RESOURCE_PATH_DESCRIPTION}目标为目录时搜索其正文，并递归搜索其成员。` }),
  query: Type.String({ minLength: 1, description: '不带分隔符的 JavaScript 正则表达式，逐行匹配正文内容。' }),
  offset: Type.Optional(Type.Integer({ minimum: 1, description: '分页起始位置：从第几条匹配结果开始返回（从 1 开始），默认 1。' })),
  limit: Type.Optional(Type.Union([Type.Integer({ minimum: 1 }), Type.Integer({ maximum: -1 })], { description: '每页返回的最大匹配条数，默认 50；负整数表示返回剩余全部结果。' })),
}, { additionalProperties: false })
export function createResourceSearchTool(bound: AiToolExecutionContext): ToolDefinition<TObject> {
  return { name: 'search', label: 'search', description: renderToolDescription('search'), parameters: searchSchema,
    async execute(_id, args, signal) {
      const { context, input } = prepareToolInput(bound, searchSchema, args, signal)
      const { path, requireDirectory } = parseReadTarget(input.path)
      const { root, allowed } = accessVfs(context, path, 'read')
      const partitions = allowed.filter(partition => !context.resourceSearchScopes || context.resourceSearchScopes.includes(resourceScopes[partition]))
      const response = await searchProject(root, { partitions, fictionPaths: context.workspaceReadPaths },
        { ...input, path }, { signal: context.signal, requireDirectory })
      return resourceResult({ ...response })
    },
  }
}
