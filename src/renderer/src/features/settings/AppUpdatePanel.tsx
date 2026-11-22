import { showError } from '../../utils/toastManager'
import { useEffect, useState } from 'react'
import { UPDATE_RATE_LIMIT_MESSAGE, type AppUpdateState } from '../../../../shared/app-update'
import { Button } from '../../components/ui/controls'

export function AppUpdatePanel() {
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
  return <div className="mt-5 border-t border-default pt-4" data-testid="app-update-panel">
    <h4 className="text-sm font-medium">应用更新</h4>
    <p className="mt-2 text-sm leading-6 aw-text-muted">从 GitHub 获取最新发布版本，下载并校验后保存文稿、重启更新。</p>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <Button variant="secondary" disabled={controlsDisabled} onClick={() => void perform('check')}>
        {busy === 'check' ? '正在检查…' : '检查更新'}
      </Button>
      {state?.availableVersion && !state.readyVersion && <Button variant="primary" disabled={controlsDisabled || !state.supported} onClick={() => void perform('download')}>
        {downloading ? '正在下载并校验…' : `下载 ${state.availableVersion}`}
      </Button>}
      {state?.readyVersion && <Button variant="primary" disabled={busy !== null} onClick={() => void perform('restart')}>保存并重启更新</Button>}
    </div>
    {downloadProgress !== null && <div className="mt-3 flex items-center gap-3">
      <progress aria-label="更新下载进度" max={100} value={downloadProgress}
        className="h-2 min-w-0 flex-1 appearance-none overflow-hidden rounded-full border-0 [&::-webkit-progress-bar]:bg-accent/15 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent" />
      <span aria-hidden="true" className="min-w-[4ch] text-right text-sm tabular-nums aw-text-muted">{downloadProgress}%</span>
    </div>}
    <p role="status" className="mt-2 text-sm aw-text-muted">
      {downloading ? '下载完成前可以继续使用 Qings。'
        : state?.readyVersion ? `版本 ${state.readyVersion} 已就绪`
          : state?.availableVersion ? `发现新版本 ${state.availableVersion}`
            : state?.checked ? '暂无新版本' : ''}
    </p>
  </div>
}
