import fs from 'node:fs'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { sha256Hex } from '../desktop/content-hash'
import { validAnnotations, type AnnotationSnapshot } from '../../shared/manuscript-annotations'
import { resolveProjectPath } from './project-path-guard'
import { isDocumentAddress } from './project-vfs'

// Leave room for both the current and baseline values in an editor recovery draft.
const MAX_BYTES = 7 * 1024 * 1024

function location(root: string) {
  return resolveProjectPath(root, 'annotations.json', { mustExist: false, expect: 'file' })
}

function validate(value: unknown): asserts value is AnnotationSnapshot['value'] {
  if (!validAnnotations(value) || value.some(item => !isDocumentAddress(item.path))) throw new Error('正文批注格式无效')
}

export function readAnnotations(root: string): AnnotationSnapshot {
  const file = location(root)
  if (!fs.existsSync(file)) return { value: [], version: '' }
  if (fs.statSync(file).size > MAX_BYTES) throw new Error('正文批注文件过大')
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file))
  const value = JSON.parse(raw)
  validate(value)
  return { value, version: sha256Hex(raw) }
}

export function saveAnnotations(root: string, { value, version }: AnnotationSnapshot): string {
  validate(value)
  const raw = JSON.stringify(value)
  if (Buffer.byteLength(raw) > MAX_BYTES) throw new Error('正文批注过多，请精简后重试')
  if (readAnnotations(root).version !== version) throw new Error('批注文件已在外部更改，未覆盖磁盘内容')
  writeTextFileAtomicSync(location(root), raw)
  return sha256Hex(raw)
}
