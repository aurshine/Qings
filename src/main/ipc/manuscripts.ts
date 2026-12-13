import { readAnnotations, saveAnnotations } from '../project/annotation-store'
import { dialog } from 'electron'
import { readDocumentDraft, saveDocumentDraft } from '../project/editor-draft-store'
import { completeWindowClose, handleTrustedIpc } from '../desktop/window'
import { requireOpenedProjectPath, projectSnapshot } from '../desktop/project-context'
import { readManuscript, refreshManuscript, saveManuscript, saveManuscriptCopy, searchManuscripts } from '../project/manuscript-service'
import { getProjectWritingStatistics } from '../project/vfs-statistics'
import { drainProjectResources } from '../project/project-lifecycle'
import { appUpdate } from '../desktop/app-update'
import { hasRunningChats } from '../llm/conversation'
import { publishResourceMutation } from './publish-resource-mutation'

export function registerManuscriptHandlers(): void {
  handleTrustedIpc('manuscript:read', async (_event, address: string, ref: string, knownDigest?: string) => {
    const root = requireOpenedProjectPath(ref)
    const value = knownDigest === undefined ? await readManuscript(root, address) : await refreshManuscript(root, address, knownDigest)
    return projectSnapshot(ref, address, value)
  })
  handleTrustedIpc('manuscript:save', async (event, input) => {
    const root = requireOpenedProjectPath(input.rootPath)
    const value = publishResourceMutation(event, input.rootPath, await saveManuscript(root, input.path, input.content, input.digest))
    return projectSnapshot(input.rootPath, input.path, value)
  })
  handleTrustedIpc('manuscript:readAnnotations', (_event, ref) => readAnnotations(requireOpenedProjectPath(ref)))
  handleTrustedIpc('manuscript:saveAnnotations', (_event, ref, snapshot) => saveAnnotations(requireOpenedProjectPath(ref), snapshot))
  handleTrustedIpc('manuscript:readDraft', (_event, address, ref) => readDocumentDraft(requireOpenedProjectPath(ref), address))
  handleTrustedIpc('manuscript:saveDraft', (_event, input) => saveDocumentDraft(requireOpenedProjectPath(input.rootPath), input.path, input.draft))
  handleTrustedIpc('manuscript:search', (_event, ref: string, query: string, area) => searchManuscripts(requireOpenedProjectPath(ref), query, area))
  handleTrustedIpc('manuscript:statistics', (_event, ref, addresses) => getProjectWritingStatistics(requireOpenedProjectPath(ref), addresses))
  handleTrustedIpc('manuscript:completeClose', async (event, reason?: unknown) => {
    if (reason !== undefined && reason !== 'update') throw new Error('关闭请求无效')
    await drainProjectResources()
    if (reason === 'update') {
      if (hasRunningChats()) throw new Error('AI 任务仍在结束，请稍后更新')
      appUpdate.apply()
    }
    completeWindowClose(event.sender.id)
  })
  handleTrustedIpc('manuscript:saveAs', async (event, content: string, ref: string, source: string) => {
    const root = requireOpenedProjectPath(ref)
    const result = await saveManuscriptCopy(root, source, content, async defaultPath => {
      const selection = await dialog.showSaveDialog({ defaultPath, filters: [{ name: 'Markdown 文稿', extensions: ['md'] }] })
      return selection.canceled ? undefined : selection.filePath
    })
    return publishResourceMutation(event, ref, result)
  })
}
