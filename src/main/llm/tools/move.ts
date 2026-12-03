import { Type, type TObject } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { AiToolExecutionContext } from './common/tool-context'
import { prepareToolInput } from './common/tool-preflight'
import { resourceResult } from './common/resource-result'
import { renderToolDescription } from './common/tool-description-loader'
import { mutateVfs } from './common/vfs-access'
import { childPath, formatAttribute, isWithinMount, parentPath, segments, VfsError } from '../../project/vfs'

const moveSchema = Type.Object({
  from: Type.String({ minLength: 1, description: '源资源的绝对虚拟路径（以 / 开头）。' }),
  to: Type.String({ minLength: 1, description: '目标位置的绝对虚拟路径（以 / 开头，须在同范围内且未被占用，不可与源路径互为祖先或后代）。' }),
}, { additionalProperties: false })

export function createMoveTool(bound: AiToolExecutionContext): ToolDefinition<TObject> {
  return { name: 'move', label: 'move', description: renderToolDescription('move'), parameters: moveSchema,
    async execute(_id, args, signal) {
      const { context, input } = prepareToolInput(bound, moveSchema, args, signal)
      const { from, to } = input
      try {
        return resourceResult(await mutateVfs(context, from, tx => {
          const renameSkill = [from, to].every(path => isWithinMount(path, '/skill') && segments(path).length === 2)
          if (!renameSkill) return tx.move(from, to)
          return tx.move(from, to, (source, destination) => source.path === childPath(from, 'SKILL.md')
            ? formatAttribute(source.raw, destination, 'name', to.slice('/skill/'.length))
            : source.raw)
        }, to))
      } catch (error) {
        if (error instanceof VfsError && error.code === 'NOT_FOUND') {
          if (error.path === from) throw new VfsError(error.code, 'from 指向的源资源尚未声明', from)
          if (error.path === parentPath(to)) throw new VfsError(error.code, 'to 的父目录尚未声明', error.path)
        }
        throw error
      }
    }
  }
}
