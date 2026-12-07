import { workspaceAreas, type WorkspaceArea } from '../../shared/workspace-area'
import { sha256Hex } from '../desktop/content-hash'
import type { ManuscriptRefresh, ManuscriptSearchResponse, ManuscriptSnapshot } from '../../shared/manuscript'
import { changeResources, getProjectVfs, saveWorkspaceCopy } from './project-vfs'
import { documentChange, type ResourceMutation } from './resource-mutation'
import { checkDigest, workspaceArea } from './resource-validation'
import { searchLiteralResourceText } from './search/project-search-service'
import { VfsError, type Snapshot } from './vfs'

function manuscript(entry: Snapshot): ManuscriptSnapshot {
  return { content: entry.content, digest: sha256Hex(entry.raw) }
}

export async function readManuscript(root: string, path: string) {
  workspaceArea(path)
  if (path.split('/').length < 3) throw new VfsError('INVALID_PATH', '请选择文件或子目录')
  return (await getProjectVfs(root)).query(path, async tx => manuscript(await tx.snapshot(path)))
}

export async function refreshManuscript(root: string, path: string, knownDigest: string): Promise<ManuscriptRefresh> {
  if (typeof knownDigest !== 'string') throw new VfsError('INVALID_FORMAT', '文稿版本无效', path)
  try {
    const snapshot = await readManuscript(root, path)
    return snapshot.digest === knownDigest ? { status: 'unchanged' } : { status: 'updated', ...snapshot }
  } catch (error) {
    if (error instanceof VfsError && error.code === 'NOT_FOUND') return { status: 'missing' }
    throw error
  }
}

export async function saveManuscript(root: string, path: string, content: string, digest: string): Promise<ResourceMutation<ManuscriptSnapshot>> {
  workspaceArea(path)
  if (path.split('/').length < 3) throw new VfsError('INVALID_PATH', '请选择文件或子目录')
  if (typeof content !== 'string') throw new VfsError('INVALID_FORMAT', '文稿保存参数无效')
  const { value, changed } = await changeResources(root, [path], async tx => {
    checkDigest(await tx.snapshot(path), digest)
    await tx.content(path, content)
    return manuscript(await tx.snapshot(path))
  })
  return { value, change: changed ? documentChange('workspace', path, 'content') : undefined }
}

export async function searchManuscripts(root: string, query: string, area: WorkspaceArea = 'fiction'): Promise<ManuscriptSearchResponse> {
  if (typeof query !== 'string' || !query.length) throw new VfsError('INVALID_FORMAT', '请输入搜索文字')
  if (!workspaceAreas.includes(area)) throw new VfsError('INVALID_PATH', '搜索分区无效')
  const { hits, errors } = await searchLiteralResourceText(root, area, query)
  return { results: hits, complete: errors.length === 0 }
}

export async function saveManuscriptCopy(root: string, source: string, content: string,
  selectFile: (suggestedFile: string) => Promise<string | undefined>): Promise<ResourceMutation<boolean>> {
  const { saved, changedAddress } = await saveWorkspaceCopy(root, source, content, selectFile)
  return { value: saved, change: changedAddress ? documentChange('workspace', changedAddress, 'structure') : undefined }
}
