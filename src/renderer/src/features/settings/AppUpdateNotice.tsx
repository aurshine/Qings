import { useEffect, useState } from 'react'
import type { AppUpdateState } from '../../../../shared/app-update'
import { Button, IconButton } from '../../components/ui/controls'
import { ArrowUpCircle, X } from 'lucide-react'
import { showToast } from '../../utils/toastManager'

function useAppUpdateState() {
  const [state, setState] = useState<AppUpdateState | null>(null)
  useEffect(() => {
    let active = true
    let changed = false
    const remove = window.electronAPI.onAppUpdateState(value => { changed = true; if (active) setState(value) })
    void window.electronAPI.getAppUpdateState().then(value => { if (active && !changed) setState(value) }).catch(() => {})
    return () => { active = false; remove() }
  }, [])
  return [state, setState] as const
}

export function AppUpdateButton({ onOpen }: { onOpen: () => void }) {
  const [state] = useAppUpdateState()
  if (!state?.availableVersion && !state?.readyVersion) return null
  return <IconButton label="更新" onClick={onOpen} className="app-rail-button aw-navigation-item">
    <ArrowUpCircle size={19} />
  </IconButton>
}

export function AppUpdateNotice({ onOpen }: { onOpen: () => void }) {
  const [state, setState] = useAppUpdateState()
  if (!state?.noticeVersion) return null
  const dismiss = async () => {
    try { setState(await window.electronAPI.dismissAppUpdateNotice()) }
    catch { showToast('error', '暂时无法保存更新提醒偏好，请重试') }
  }
  return <aside role="status" aria-live="polite" data-testid="app-update-notice"
    className="fixed bottom-5 right-5 z-40 w-[340px] max-w-[calc(100vw-40px)] rounded-xl border border-default bg-panel p-4 [box-shadow:var(--aw-shadow-overlay)]">
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm font-medium">Qings {state.noticeVersion} 可更新</p>
      <IconButton label="忽略此版本" onClick={() => void dismiss()}><X size={15} /></IconButton>
    </div>
    <p className="mt-1 text-sm aw-text-muted">准备好后再更新，当前写作不会中断。</p>
    <Button className="mt-3" variant="secondary" onClick={() => { onOpen(); void dismiss() }}>查看更新</Button>
  </aside>
}
