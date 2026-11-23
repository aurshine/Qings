import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import koffi from 'koffi'
import { writeTextFileAtomicSync } from './atomic-write'

function bindWindowsReplacement() {
  const kernel = koffi.load('kernel32.dll')
  const replace = kernel.func('int __stdcall ReplaceFileW(str16, str16, str16, uint32_t, void *, void *)')
  const move = kernel.func('int __stdcall MoveFileExW(str16, str16, uint32_t)')
  const lastError = kernel.func('uint32_t __stdcall GetLastError()')
  return (source: string, destination: string) => {
    const backup = source + '.bak'
    const originalPath = path.toNamespacedPath(destination)
    const backupPath = path.toNamespacedPath(backup)
    if (!replace(originalPath, path.toNamespacedPath(source), backupPath, 0, null, null)) {
      const code = lastError()
      // ReplaceFileW can move the original to its backup before publication fails.
      // A zero-flags move restores it only if nobody has recreated the target.
      if (fs.existsSync(backup) && !move(backupPath, originalPath, 0)) {
        throw new Error(`ReplaceFileW 失败 (Win32 ${code})，原文件保留在 ${backup}，还原失败 (Win32 ${lastError()})`)
      }
      throw new Error(`ReplaceFileW 失败 (Win32 ${code})：${destination}`)
    }
    try { fs.unlinkSync(backup) } catch { /* The new resource is already committed. */ }
  }
}

let replaceWithBackup: ReturnType<typeof bindWindowsReplacement> | undefined

/** Replace an existing VFS file. First publication uses the commit layer's exclusive link. */
export function replaceResourceFileSync(file: string, content: string) {
  if (process.platform !== 'win32') return writeTextFileAtomicSync(file, content)
  const temporary = path.join(path.dirname(file), '.qings-' + randomUUID() + '.tmp')
  const fd = fs.openSync(temporary, 'wx')
  try {
    try {
      fs.writeFileSync(fd, content, 'utf8')
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    try { fs.renameSync(temporary, file) }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') throw error
      replaceWithBackup ??= bindWindowsReplacement()
      replaceWithBackup(temporary, file)
    }
  } catch (error) {
    try { fs.unlinkSync(temporary) } catch { /* Preserve the publication error. */ }
    throw error
  }
}
