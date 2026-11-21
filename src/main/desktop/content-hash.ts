import { createHash } from 'node:crypto'

/** Single content-digest implementation for project persistence and identity. */
export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}
