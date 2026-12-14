import { Download, RotateCw } from 'lucide-react'
import { IconButton } from '../../components/ui/controls'
import { useAppUpdate } from './useAppUpdate'

export function AppUpdateButton() {
  const { state, perform, downloading, downloadProgress, controlsDisabled } = useAppUpdate()
  if (!state?.availableVersion) return null
  if (downloading) {
    const progress = downloadProgress ?? 0
    return <div className="app-rail-button app-update-progress" role="progressbar" aria-label="更新下载进度" aria-valuenow={progress}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
        <circle cx="12" cy="12" r="10" opacity=".2" />
        <circle cx="12" cy="12" r="10" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - progress}
          transform="rotate(-90 12 12)" className="motion-safe:transition-[stroke-dashoffset]" />
        <path d="M12 7.5v9m-4-4 4 4 4-4" strokeLinejoin="round" />
      </svg>
      <span>{progress}%</span>
    </div>
  }
  const ready = Boolean(state.readyVersion)
  return <IconButton label={ready ? '保存并重启更新' : '更新'} className="app-rail-button aw-navigation-item app-update-action"
    disabled={controlsDisabled || !state.supported} onClick={() => void perform(ready ? 'restart' : 'download')}>
    {ready ? <RotateCw size={19} /> : <Download size={19} />}
    <span>{ready ? '重启' : '更新'}</span>
  </IconButton>
}
