import { Type, type TObject } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { childPath, formatAttribute, isWithinMount, PARTITIONS, VfsError } from '../../project/vfs'
import type { AiToolExecutionContext } from './common/tool-context'
import { prepareToolInput } from './common/tool-preflight'
import { accessVfs, parseReadTarget, RESOURCE_PATH_DESCRIPTION } from './common/vfs-access'
import { resourceResult } from './common/resource-result'
import { renderToolDescription } from './common/tool-description-loader'

const readSchema = Type.Object({
  requests: Type.Array(Type.Object({
    path: Type.String({ minLength: 1, description: RESOURCE_PATH_DESCRIPTION }),
    offset: Type.Optional(Type.Integer({ minimum: 1, description: '分页起始位置：从第几行正文开始读取（从 1 开始），默认 1。' })),
    limit: Type.Optional(Type.Union([Type.Integer({ minimum: 1 }), Type.Integer({ maximum: -1 })], { description: '每次读取的正文行数上限，默认 2000；负整数表示读取剩余全部正文（目录忽略分页并返回完整内容）。' })),
  }, { additionalProperties: false }), { minItems: 1, description: '要读取的资源请求列表（即使只读单个目标也须使用数组）。' }),
}, { additionalProperties: false })

export function createReadTool(bound: AiToolExecutionContext): ToolDefinition<TObject> {
  return { name: 'read', label: 'read', description: renderToolDescription('read'), parameters: readSchema,
    async execute(_id, args, signal) {
      const { input, context } = prepareToolInput(bound, readSchema, args, signal)
      const items = []
      for (const [index, { path: requestedPath, offset, limit }] of input.requests.entries()) {
        context.signal?.throwIfAborted()
        const { path, requireDirectory } = parseReadTarget(requestedPath)
        let validPath: string | undefined
        try {
          const access = accessVfs(context, path, 'read')
          validPath = path
          const pool = await access.pool()
          const restricted = isWithinMount(path, '/fiction') ? context.workspaceReadPaths : undefined
          if (restricted && !restricted.some(address => isWithinMount(address, path))) {
            throw new VfsError('UNSUPPORTED', '资源不在授权的阅读范围内', path)
          }
          const filterChildren = (path === '/' && access.allowed.length < PARTITIONS.length) || restricted !== undefined
          if (requireDirectory || filterChildren) {
            const directory = await pool.query(path, tx => tx.snapshot(path, requireDirectory), context.signal)
            if (directory.kind === 'directory') {
              let text = directory.raw
              if (filterChildren) {
                const children = directory.children.filter(child => {
                  const address = childPath(path, child.name)
                  return restricted ? restricted.some(item => isWithinMount(item, address)) : access.allowed.some(item => item === child.name)
                })
                text = formatAttribute(text, path, 'children', children.map(child => ({ ...child })))
              }
              items.push({ path, kind: directory.kind, text, pagination: null, diagnostics: directory.diagnostics })
              continue
            }
          }
          items.push(await pool.read(path, offset, limit))
        } catch (error) {
          if (!(error instanceof VfsError)) throw error
          items.push({ path: validPath ?? error.path, request_index: index, code: error.code, error: error.message })
        }
      }
      return resourceResult({ items })
    }
  }
}
