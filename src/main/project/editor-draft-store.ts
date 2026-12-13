import fs from 'fs'
import { ANNOTATIONS_KEY } from '../../shared/manuscript-annotations'
import path from 'node:path'
import { sha256Hex } from '../desktop/content-hash'
import { resolveProjectPath } from './project-path-guard'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { MAX_MANUSCRIPT_BYTES, type ManuscriptDraft } from '../../shared/manuscript'
import { isDocumentAddress, partitionOf, validateManuscriptContent } from './project-vfs'
import { workspaceArea } from './resource-validation'

import { RESOURCE_BYTE_LIMITS } from '../../shared/resource-limits'

const MAX_BYTES = 16 * 1024 * 1024
// JSON can escape each source byte sixfold; a draft holds both current and baseline values.
function draftLimit(key: string) {
  const partition = key === 'skill:create' ? 'skill' : partitionOf(key)
  if (partition === 'skill' || partition === 'backstage') return RESOURCE_BYTE_LIMITS[partition] * 12 + 64 * 1024
  return MAX_BYTES
}

function draftPath(root: string, key: string): string {
  if (key !== ANNOTATIONS_KEY && key !== 'skill:create' && !isDocumentAddress(key)) throw new Error('编辑草稿地址无效')
  const name = sha256Hex(key)
  return resolveProjectPath(root, `editor-drafts/${name}.json`, { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export function readEditorDraft(root: string, key: string): string | null {
  const file = draftPath(root, key)
  if (!fs.existsSync(file)) return null
  if (fs.statSync(file).size > draftLimit(key)) throw new Error('编辑草稿过大')
  return fs.readFileSync(file, 'utf8')
}

export function hasEditorDraft(root: string, key: string): boolean {
  return fs.existsSync(draftPath(root, key))
}

export function saveEditorDraft(root: string, key: string, content: string | null): void {
  const file = draftPath(root, key)
  if (content === null) { fs.rmSync(file, { force: true }); return }
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > draftLimit(key)) throw new Error('编辑草稿无效或过大')
  JSON.parse(content)
  writeTextFileAtomicSync(file, content)
}

function baselinePath(root: string, digest: string): string {
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('恢复基线引用无效')
  return resolveProjectPath(root, `editor-drafts/objects/${digest}.txt`, { mustExist: false, allowMissingParents: true, expect: 'file' })
}
export function readDocumentDraft(root: string, key: string): ManuscriptDraft | null {
  workspaceArea(key)
  const file = draftPath(root, key)
  if (!fs.existsSync(file)) return null
  if (fs.statSync(file).size > MAX_MANUSCRIPT_BYTES * 6 + 4096) throw new Error('文稿恢复快照过大')
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file)))
  if (!data || Object.keys(data).some(field => !['content', 'digest', 'baselineRef', 'editRevision'].includes(field)) || typeof data.digest !== 'string' || data.digest.length > 256 || !Number.isSafeInteger(data.editRevision) || data.editRevision < 0) throw new Error('文稿恢复快照格式无效')
  validateManuscriptContent(data.content)
  const object = baselinePath(root, data.baselineRef)
  if (fs.statSync(object).size > MAX_MANUSCRIPT_BYTES) throw new Error('恢复基线过大')
  const baseline = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(object))
  if (sha256Hex(baseline) !== data.baselineRef) throw new Error('恢复基线对象损坏')
  return { content: data.content, digest: data.digest, baseline, baselineRef: data.baselineRef, editRevision: data.editRevision }
}
export function saveDocumentDraft(root: string, key: string, draft: ManuscriptDraft | null): string | null {
  workspaceArea(key)
  const file = draftPath(root, key)
  if (draft === null) { fs.rmSync(file, { force: true }); return null }
  validateManuscriptContent(draft.content)
  if (typeof draft.digest !== 'string' || draft.digest.length > 256 || (draft.editRevision !== undefined && (!Number.isSafeInteger(draft.editRevision) || draft.editRevision < 0))) throw new Error('恢复版本无效')
  if (draft.baseline === undefined && draft.baselineRef === undefined) throw new Error('恢复基线缺失')
  const baseline = draft.baseline ?? null
  if (baseline !== null) validateManuscriptContent(baseline)
  const baselineRef = baseline !== null ? sha256Hex(baseline) : draft.baselineRef!
  const object = baselinePath(root, baselineRef)
  if (fs.existsSync(object)) {
    if (fs.statSync(object).size > MAX_MANUSCRIPT_BYTES) throw new Error('恢复基线过大')
    if (baseline !== null && sha256Hex(fs.readFileSync(object)) !== baselineRef) throw new Error('恢复基线对象损坏')
  } else {
    if (baseline === null) throw new Error('恢复基线对象缺失')
    writeTextFileAtomicSync(object, baseline)
  }
  writeTextFileAtomicSync(file, JSON.stringify({ content: draft.content, digest: draft.digest, baselineRef, editRevision: draft.editRevision ?? 0 }))
  return baselineRef
}

export function collectUnusedDraftBaselines(root: string): number {
  const directory = resolveProjectPath(root, 'editor-drafts', { mustExist: false, allowMissingParents: true, expect: 'directory' })
  if (!fs.existsSync(directory)) return 0
  const objects = resolveProjectPath(root, path.join(directory, 'objects'), { mustExist: false, expect: 'directory' })
  if (!fs.existsSync(objects)) return 0
  const referenced = new Set<string>()
  for (const name of fs.readdirSync(directory)) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
    const file = resolveProjectPath(root, path.join(directory, name), { expect: 'file' })
    const { baselineRef } = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (baselineRef === undefined || referenced.has(baselineRef)) continue
    const baseline = baselinePath(root, baselineRef)
    if (sha256Hex(fs.readFileSync(baseline, 'utf8')) !== baselineRef) throw new Error('恢复基线对象损坏；取消清理')
    referenced.add(baselineRef)
  }
  const unused = fs.readdirSync(objects).filter(name => /^[a-f0-9]{64}\.txt$/.test(name) && !referenced.has(name.slice(0, -4)))
  for (const name of unused) fs.unlinkSync(baselinePath(root, name.slice(0, -4)))
  return unused.length
}
