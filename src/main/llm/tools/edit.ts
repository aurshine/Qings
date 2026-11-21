import { Type, type TObject } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { AiToolExecutionContext } from './common/tool-context'
import { prepareToolInput } from './common/tool-preflight'
import { resourceResult } from './common/resource-result'
import { mutateVfs, RESOURCE_PATH_DESCRIPTION } from './common/vfs-access'
import { renderToolDescription } from './common/tool-description-loader'

const editSchema = Type.Object({
  path: Type.String({ minLength: 1, description: RESOURCE_PATH_DESCRIPTION }),
  old_text: Type.String({ minLength: 1, maxLength: 1000000, description: '当前原文中恰好出现一次的精确文本。' }),
  new_text: Type.String({ maxLength: 1000000, description: '替换后的文本（须包含所需换行）；空字符串表示删除该片段。' }),
}, { additionalProperties: false })

export function createEditTool(bound: AiToolExecutionContext): ToolDefinition<TObject> {
  return { name: 'edit', label: 'edit', description: renderToolDescription('edit'), parameters: editSchema,
    async execute(_id, args, signal) {
      const { context, input } = prepareToolInput(bound, editSchema, args, signal)
      return resourceResult(await mutateVfs(context, input.path, tx => tx.patch(input.path, input.old_text, input.new_text)))
    }
  }
}
