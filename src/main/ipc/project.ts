import { handleTrustedIpc } from '../desktop/window'
import { app } from 'electron'
import { getCurrentProjectPath, setCurrentProjectPath, releaseOpenedProject, requireOpenedProjectPath, projectSnapshot, publishProjectResourceChanged } from '../desktop/project-context'
import { collectUnusedDraftBaselines, readEditorDraft, saveEditorDraft } from '../project/editor-draft-store'
import { readLastProjectPath } from '../desktop/last-project-store'
import { getProjectName, setProjectName } from '../project/project-ui-state-store'
import { readCreativeMemory, saveCreativeMemory, listMemoryDocuments, editMemory, type MemoryEdit } from '../project/memory-service'
import { readProjectBackground, writeProjectBackground, clearProjectBackground } from '../project/project-background-store'
import { logError, logInfo } from '../desktop/debug-log'
import { clearTurnChanges } from '../project/turn-change-store'
import { publishResourceMutation } from './publish-resource-mutation'

export function registerProjectHandlers(): void {
  handleTrustedIpc('project:clearCacheData', (event, projectRef: string) => {
    const root = requireOpenedProjectPath(projectRef)
    const removedHistories = clearTurnChanges(root)
    publishProjectResourceChanged(event.sender, projectRef, { scope: 'workspace', resourceId: 'turn-change-history', kind: 'deleted' })
    return { removed: collectUnusedDraftBaselines(root), removedHistories }
  })
  handleTrustedIpc('project:readBackground', (_event, projectRef: string) => readProjectBackground(requireOpenedProjectPath(projectRef)))
  handleTrustedIpc('project:writeBackground', (_event, projectRef: string, data: string) => writeProjectBackground(requireOpenedProjectPath(projectRef), data))
  handleTrustedIpc('project:clearBackground', (_event, projectRef: string) => clearProjectBackground(requireOpenedProjectPath(projectRef)))
  handleTrustedIpc('project:readEditorDraft', (_event, root: string, key: string) => readEditorDraft(requireOpenedProjectPath(root), key))
  handleTrustedIpc('project:saveEditorDraft', (_event, root: string, key: string, content: string | null) => saveEditorDraft(requireOpenedProjectPath(root), key, content))
  handleTrustedIpc('project:getLastPath', () => readLastProjectPath(app.getPath('userData')))
  handleTrustedIpc('project:setCurrentPath', async (_event, rootPath: string) => {
    logInfo('project.open.begin', { rootPath })
    try {
      const projectRef = await setCurrentProjectPath(rootPath)
      logInfo('project.open.end', { rootPath: getCurrentProjectPath() })
      return projectRef
    } catch (error) {
      logError('project.open', error, { rootPath })
      throw error
    }
  })
  handleTrustedIpc('project:release', (_event, projectRef: string) => releaseOpenedProject(projectRef))
  handleTrustedIpc('project:getName', (_event, projectRef: string) => {
    const rootPath = requireOpenedProjectPath(projectRef)
    return getProjectName(rootPath)
  })
  handleTrustedIpc('project:setName', (event, projectRef: string, projectName: string) => {
    const rootPath = requireOpenedProjectPath(projectRef)
    const result = setProjectName(rootPath, projectName)
    publishProjectResourceChanged(event.sender, projectRef, { scope: 'workspace', resourceId: 'project-name', kind: 'metadata' })
    logInfo('project.rename', { projectName })
    return result
  })
  handleTrustedIpc('project:listMemory', async (_event, projectRef: string) => {
    const root = requireOpenedProjectPath(projectRef)
    return projectSnapshot(root, '/memory', { items: await listMemoryDocuments(root) })
  })
  handleTrustedIpc('project:editMemory', async (event, projectRef: string, edits: MemoryEdit[]) => {
    const root = requireOpenedProjectPath(projectRef)
    publishResourceMutation(event, projectRef, await editMemory(root, edits))
  })
  handleTrustedIpc('project:readCreativeMemory', async (_event, projectRef: string, address = '/memory/memory.md') => {
    const rootPath = requireOpenedProjectPath(projectRef)
    const result = await readCreativeMemory(rootPath, address)
    return projectSnapshot(rootPath, result.path, result)
  })
  handleTrustedIpc('project:saveCreativeMemory', async (event, content: string, digest: string, projectRoot: string, address: string) => {
    const rootPath = requireOpenedProjectPath(projectRoot)
    const result = publishResourceMutation(event, projectRoot, await saveCreativeMemory(rootPath, address, content, digest))
    logInfo('project.memory.save', { length: content.length })
    return projectSnapshot(rootPath, result.path, result)
  })
}
