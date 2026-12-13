import { useEffect, useState } from 'react'
import type { AppUpdateState } from '../../../../shared/app-update'
import { IconButton } from '../../components/ui/controls'
import { CircleArrowUp } from 'lucide-react'

export function AppUpdateButton({ onOpen }: { onOpen: () => void }) {
  const [state, setState] = useState<AppUpdateState | null>(null)
  useEffect(() => {
    let active = true
    let changed = false
    const remove = window.electronAPI.onAppUpdateState(value => { changed = true; if (active) setState(value) })
    void window.electronAPI.getAppUpdateState().then(value => { if (active && !changed) setState(value) }).catch(() => {})
    return () => { active = false; remove() }
  }, [])
  if (!state?.availableVersion) return null
  return <IconButton label="更新" className="app-rail-button aw-navigation-item" onClick={onOpen}>
    <CircleArrowUp size={19} /><span>更新</span>
  </IconButton>
}
