import type { AiToolExecutionContext } from './tool-context'
import { segments, VfsError } from '../../../project/vfs'
import { redactDiagnostic } from '../../../../shared/diagnostic-text'

function projectText(value: string, context: AiToolExecutionContext): string {
  const root = context.rootPath
  const text = root ? value.split(root).join('/fiction').split(root.replace(/\\/g, '/')).join('/fiction') : value
  return redactDiagnostic(text.replace(/\.Qings[\\/][^\s"']+/g, '[internal resource]'))
}

export function projectResourceError(error: unknown, context: AiToolExecutionContext): Error {
  if (error instanceof VfsError) {
    let address = ''
    if (error.path) {
      try {
        segments(error.path)
        address = '\n涉及资源：' + error.path
      } catch { /* Invalid input paths are identified by the argument or request index. */ }
    }
    return new Error('[' + error.code + '] ' + projectText(error.message + address, context))
  }
  if ((error as NodeJS.ErrnoException)?.code) return new Error('[IO_ERROR] 资源操作失败')
  return new Error(projectText(error instanceof Error ? error.message : String(error), context))
}
