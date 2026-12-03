import type { TSchema } from 'typebox'
import { parseSchema } from '../../../../shared/pi-schema'
import type { AiToolExecutionContext } from './tool-context'
import { VfsError } from '../../../project/vfs'

/** Validate the call before any tool-specific work begins. */
export function prepareToolInput<T extends TSchema>(bound: AiToolExecutionContext, schema: T, args: unknown, signal?: AbortSignal) {
  const combined = signal && bound.signal ? AbortSignal.any([signal, bound.signal]) : signal ?? bound.signal
  if (combined?.aborted) throw new VfsError('CANCELLED', '资源操作已取消')
  try { return { context: { ...bound, signal: combined }, input: parseSchema(schema, args) } }
  catch (error) {
    const detail = error instanceof Error ? error.message : '请检查字段及其值'
    throw new VfsError('INVALID_FORMAT', '工具参数不符合声明格式\n' + detail)
  }
}
