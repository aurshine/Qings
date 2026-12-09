import type { AiToolExecutionContext } from './tool-context'
import { PARTITIONS, segments, VfsError, VFS_DIRECTORY } from '../../../project/vfs'
import { redactDiagnostic } from '../../../../shared/diagnostic-text'

function projectText(value: string, context: AiToolExecutionContext): string {
  const root = context.rootPath
  if (!root || root === '/') return redactDiagnostic(value)
  const prefix = root.replace(/[\\/]$/, '').split(/[\\/]/)
    .map(segment => segment.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('[/\\\\]')
  const quotedPath = String.raw`(['"])${prefix}[/\\]([^\r\n]*?)\1`
  const unquotedPath = String.raw`${prefix}[/\\]([^\s'"<>]*)`
  const rootPath = String.raw`${prefix}(?=$|[\s'":])`
  const diskPath = new RegExp(`${quotedPath}|${unquotedPath}|${rootPath}`, process.platform === 'win32' ? 'gi' : 'g')
  return redactDiagnostic(value.replace(diskPath, (_match, quote, quotedPath, unquotedPath) => {
    const relativePath = (quotedPath ?? unquotedPath ?? '').replace(/\\/g, '/')
    const [directory, partition] = relativePath.split('/')
    const address = directory === VFS_DIRECTORY && PARTITIONS.some(name => name === partition)
      ? relativePath.slice(VFS_DIRECTORY.length) : '[internal resource]'
    return quote ? quote + address + quote : address
  }))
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
