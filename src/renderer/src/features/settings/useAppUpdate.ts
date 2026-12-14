import { showError } from '../../utils/toastManager'
import { useEffect, useState } from 'react'
import { UPDATE_RATE_LIMIT_MESSAGE, type AppUpdateState } from '../../../../shared/app-update'

export function useAppUpdate() {
  const [state, setState] = useState<AppUpdateState | null>(null)
  const [busy, setBusy] = useState<'check' | 'download' | 'restart' | null>(null)
  useEffect(() => {
    let active = true
    let changed = false
    const remove = window.electronAPI.onAppUpdateState(value => { changed = true; if (active) setState(value) })
    window.electronAPI.getAppUpdateState().then(value => { if (active && !changed) setState(value) })
      .catch(error => { if (active) showError('无法读取更新状态', error) })
    return () => { active = false; remove() }
  }, [])
  const perform = async (operation: 'check' | 'download' | 'restart') => {
    setBusy(operation)
    try {
      if (operation === 'check') setState(await window.electronAPI.checkAppUpdate())
      else if (operation === 'download') setState(await window.electronAPI.downloadAppUpdate())
      else await window.electronAPI.requestAppUpdate()
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      const fallback = { check: '检查更新失败，请稍后重试', download: '下载更新失败，请重试', restart: '启动更新失败，请重试' }
      showError(operation === 'check' && message.endsWith(UPDATE_RATE_LIMIT_MESSAGE) ? UPDATE_RATE_LIMIT_MESSAGE : fallback[operation], error)
      setState(await window.electronAPI.getAppUpdateState().catch(() => null))
    } finally { setBusy(null) }
  }
  const downloadProgress = state?.downloadProgress ?? null
  const downloading = busy === 'download' || downloadProgress !== null
  const controlsDisabled = busy !== null || downloading
  return { state, busy, perform, downloadProgress, downloading, controlsDisabled }
}
