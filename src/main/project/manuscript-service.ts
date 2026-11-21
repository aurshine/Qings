import { sha256Hex } from '../desktop/content-hash'
import type { ManuscriptSearchResponse, ManuscriptSnapshot } from '../../shared/manuscript'
import { changeResources, getProjectVfs, saveFictionCopy } from './project-vfs'
import { documentChange, type ResourceMutation } from './resource-mutation'
import { checkDigest, requireDocument, requireResourceScope } from './resource-validation'
import { searchLiteralResourceText } from './search/project-search-service'
import { VfsError, type Snapshot } from './vfs'

const FICTION_ROOT = '/fiction'

function manuscript(entry: Snapshot): ManuscriptSnapshot {
  const digest = sha256Hex(entry.raw)
  return { content: entry.content, digest, signature: digest }
}

export async function readManuscript(root: string, path: string) {
  requireResourceScope(path, FICTION_ROOT)
  return (await getProjectVfs(root)).query(path, async tx => manuscript(requireDocument(await tx.snapshot(path))))
}

export async function getManuscriptSignature(root: string, path: string): Promise<string | null> {
  try { return (await readManuscript(root, path)).digest }
  catch (error) {
    if (error instanceof VfsError && error.code === 'NOT_FOUND') return null
    throw error
  }
}

export async function saveManuscript(root: string, path: string, content: string, digest: string): Promise<ResourceMutation<ManuscriptSnapshot>> {
  requireResourceScope(path, FICTION_ROOT)
  if (typeof content !== 'string') throw new VfsError('INVALID_FORMAT', '文稿保存参数无效')
  const { value, changed } = await changeResources(root, [path], async tx => {
    checkDigest(requireDocument(await tx.snapshot(path)), digest)
    await tx.content(path, content)
    return manuscript(await tx.snapshot(path))
  })
  return { value, change: changed ? documentChange('workspace', path, 'content') : undefined }
}

export async function searchManuscripts(root: string, query: string): Promise<ManuscriptSearchResponse> {
  if (typeof query !== 'string' || !query.length) throw new VfsError('INVALID_FORMAT', '请输入搜索文字')
  const { hits, errors } = await searchLiteralResourceText(root, 'fiction', FICTION_ROOT, query)
  return { results: hits, complete: errors.length === 0 }
}

export async function saveManuscriptCopy(root: string, source: string, content: string,
  selectFile: (suggestedFile: string) => Promise<string | undefined>): Promise<ResourceMutation<boolean>> {
  const { saved, changedAddress } = await saveFictionCopy(root, source, content, selectFile)
  return { value: saved, change: changedAddress ? documentChange('workspace', changedAddress, 'structure') : undefined }
}
