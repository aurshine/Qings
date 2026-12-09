import { collectUnusedDraftBaselines } from './editor-draft-store'
import { getProjectVfs } from './project-vfs'
import { clearTurnChanges } from './turn-change-store'
import { VfsError } from './vfs'

export async function clearProjectCache(root: string, hasActiveChat: () => boolean, onHistoriesCleared: () => void) {
  const vfs = await getProjectVfs(root)
  let removed = 0
  let removedHistories = 0
  const removedResources = await vfs.clearUndeclaredResources(() => {
    if (hasActiveChat()) throw new VfsError('CONFLICT', '请先停止此项目的生成任务，再清理缓存数据')
    removedHistories = clearTurnChanges(root)
    onHistoriesCleared()
    removed = collectUnusedDraftBaselines(root)
  })
  return { removed, removedHistories, removedResources }
}
