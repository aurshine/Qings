import { useEffect, useRef } from 'react'

/** Show the native window only after project configuration and two layout frames. */
export function useStartupWindow(startupReady: boolean, root: string | null, settingsReadyRoot: string | null) {
  const shown = useRef(false)
  useEffect(() => {
    if (shown.current || !startupReady || (root && settingsReadyRoot !== root)) return
    let active = true, secondFrame = 0
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (!active) return
        void window.electronAPI.showWindowWhenReady().then(() => {
          if (!active) return
          shown.current = true
          requestAnimationFrame(() => { delete document.documentElement.dataset.awBooting })
        }).catch(error => console.error('显示应用窗口失败：', error))
      })
    })
    return () => { active = false; cancelAnimationFrame(firstFrame); cancelAnimationFrame(secondFrame) }
  }, [startupReady, root, settingsReadyRoot])
}
