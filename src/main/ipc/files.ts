import { dialog, shell } from 'electron'
import { handleTrustedIpc } from '../desktop/window'
import { requireOpenedProjectPath } from '../desktop/project-context'
import { copyTreeEntry, createTreeEntry, deleteTreeEntry, listResourceDirectory, moveTreeEntry, projectTree, renameTreeEntry, reorderFiles, revealAddress } from '../project/file-tree-service'
import { publishResourceMutation } from './publish-resource-mutation'

export function registerFileHandlers(): void {
  handleTrustedIpc('fs:selectDirectory', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })
  handleTrustedIpc('fs:revealInExplorer', async (_event, ref: string, path: string) => {
    await revealAddress(requireOpenedProjectPath(ref), path, filename => shell.showItemInFolder(filename))
    return { success: true }
  })
  handleTrustedIpc('fs:getDirectoryTree', (_event, ref: string, path: string) => projectTree(requireOpenedProjectPath(ref), path))
  handleTrustedIpc('fs:listResourceDirectory', (_event, ref: string, path: string) => listResourceDirectory(requireOpenedProjectPath(ref), path))
  handleTrustedIpc('fs:createFile', async (event, ref, { dirPath, fileName }) =>
    publishResourceMutation(event, ref, await createTreeEntry(requireOpenedProjectPath(ref), dirPath, fileName, 'file')))
  handleTrustedIpc('fs:createDirectory', async (event, ref, { dirPath, folderName }) =>
    publishResourceMutation(event, ref, await createTreeEntry(requireOpenedProjectPath(ref), dirPath, folderName, 'directory')))
  handleTrustedIpc('fs:setFileTreeOrder', async (event, ref: string, parent: string, names: string[]) =>
    publishResourceMutation(event, ref, await reorderFiles(requireOpenedProjectPath(ref), parent, names)))
  handleTrustedIpc('fs:rename', async (event, ref, { oldPath, newName }) =>
    publishResourceMutation(event, ref, await renameTreeEntry(requireOpenedProjectPath(ref), oldPath, newName)))
  handleTrustedIpc('fs:moveFile', async (event, ref, { sourcePath, destDirPath, destinationOrder }) =>
    publishResourceMutation(event, ref, await moveTreeEntry(requireOpenedProjectPath(ref), sourcePath, destDirPath, destinationOrder)))
  handleTrustedIpc('fs:delete', async (event, ref, path) =>
    publishResourceMutation(event, ref, await deleteTreeEntry(requireOpenedProjectPath(ref), path)))
  handleTrustedIpc('fs:duplicate', async (event, ref, path) =>
    publishResourceMutation(event, ref, await copyTreeEntry(requireOpenedProjectPath(ref), path)))
}
