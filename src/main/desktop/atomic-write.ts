import fs, { promises as fsPromises } from 'fs'
import path from 'path'
import writeFileAtomic from 'write-file-atomic'
import { setTimeout as delay } from 'node:timers/promises'

const WINDOWS_RENAME_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RETRY_DELAYS_MS = [25, 75, 150, 300]

function isRetryableRenameError(error: unknown): boolean {
  const nodeError = error as NodeJS.ErrnoException
  return nodeError.syscall === 'rename' && !!nodeError.code && WINDOWS_RENAME_ERRORS.has(nodeError.code)
}

/**
 * Uses npm's battle-tested atomic writer. Windows scanners and sync clients can
 * transiently lock a newly-created temp file, so rename failures are retried.
 * Persistent failures are reported without opening the destination for writing,
 * including first-run creation. A failed save must never truncate valid data.
 */
export async function writeBinaryFileAtomic(filePath: string, content: Buffer): Promise<void> {
  await fsPromises.mkdir(path.dirname(filePath), { recursive: true })
  let lastError: unknown
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await writeFileAtomic(filePath, content, { fsync: true })
      return
    } catch (error) {
      lastError = error
      if (!isRetryableRenameError(error)) throw error
      if (attempt < RETRY_DELAYS_MS.length) await delay(RETRY_DELAYS_MS[attempt])
    }
  }
  throw lastError
}

export function writeTextFileAtomicSync(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileAtomic.sync(filePath, content, { encoding: 'utf8', fsync: true })
}
