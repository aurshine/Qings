import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_WRITING_PREFERENCES, type WritingPreferences } from '../../../shared/manuscript'
import { loadProjectUIState, projectUIStateSnapshot, queueProjectUIState, subscribeProjectUIState } from './project-ui-state'
import { showToast } from '../utils/toastManager'

export function useWritingPreferences(rootPath: string | null) {
  const [, refresh] = useState(0)
  const [local, setLocal] = useState(DEFAULT_WRITING_PREFERENCES)
  const snapshot = rootPath ? projectUIStateSnapshot(rootPath) : undefined
  useEffect(() => {
    if (!rootPath) return
    let active = true
    const detach = subscribeProjectUIState(rootPath, () => refresh(value => value + 1))
    void loadProjectUIState(rootPath).catch(error => {
      if (active) showToast('error', `加载写作偏好失败：${String(error)}`)
    })
    return () => { active = false; detach() }
  }, [rootPath])
  const savedPreferences = snapshot?.writingPreferences
  const preferences = useMemo(() => rootPath ? { ...DEFAULT_WRITING_PREFERENCES, ...savedPreferences } : local, [rootPath, savedPreferences, local])
  const patch = (value: Partial<WritingPreferences>) => {
    if (rootPath) queueProjectUIState(rootPath, { writingPreferences: value })
    else setLocal(previous => ({ ...previous, ...value }))
  }
  return { preferences, ready: !rootPath || snapshot !== undefined, patch }
}
