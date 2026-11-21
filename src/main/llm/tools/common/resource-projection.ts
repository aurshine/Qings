import type { AiToolExecutionContext } from './tool-context'
import { VfsError } from '../../../project/vfs'
import { redactDiagnostic } from '../../../../shared/diagnostic-text'

function projectText(value: string, context: AiToolExecutionContext): string {
  const root = context.rootPath
  const text = root ? value.split(root).join('/fiction').split(root.replace(/\\/g, '/')).join('/fiction') : value
  return redactDiagnostic(text.replace(/\.Qings[\\/][^\s"']+/g, '[internal resource]'))
}

export function projectResourceError(error: unknown, context: AiToolExecutionContext): Error {
  if (error instanceof VfsError) return new Error('[' + error.code + '] ' + projectText(error.message, context))
  if ((error as NodeJS.ErrnoException)?.code) return new Error('[IO_ERROR] 资源操作失败')
  return new Error(projectText(error instanceof Error ? error.message : String(error), context))
}
