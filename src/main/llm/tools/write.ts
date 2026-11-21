import { Type, type TObject } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { AiToolExecutionContext } from './common/tool-context'
import { prepareToolInput } from './common/tool-preflight'
import { resourceResult } from './common/resource-result'
import { mutateVfs, RESOURCE_PATH_DESCRIPTION } from './common/vfs-access'
import { renderToolDescription } from './common/tool-description-loader'

const writeSchema = Type.Object({
  path: Type.String({ minLength: 1, description: RESOURCE_PATH_DESCRIPTION }),
  mode: Type.Union([Type.Literal('append'), Type.Literal('overwrite')], { description: '写入模式：overwrite 替换目标完整原文；append 在当前原文末尾逐字追加。' }),
  content: Type.String({ maxLength: 1000000, description: '待写入内容：overwrite 时为目标完整原文；append 时为末尾追加的文本（按需自带换行符）。' }),
}, { additionalProperties: false })

export function createWriteTool(bound: AiToolExecutionContext): ToolDefinition<TObject> {
  return { name: 'write', label: 'write', description: renderToolDescription('write'), parameters: writeSchema,
    async execute(_id, args, signal) {
      const { context, input } = prepareToolInput(bound, writeSchema, args, signal)
      return resourceResult(await mutateVfs(context, input.path, tx => input.mode === 'append'
        ? tx.append(input.path, input.content) : tx.edit(input.path, input.content)))
    }
  }
}
