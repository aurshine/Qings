import { useEffect, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import ViewportPortal from '../ViewportPortal'
import { MenuSurface } from './Menu'

export function useContextMenu<T>(scope: string | null) {
  const [menu, setMenu] = useState<{ target: T; x: number; y: number; instanceId: number } | null>(null)
  const close = () => setMenu(null)
  useEffect(close, [scope])
  useEffect(() => {
    if (!menu) return
    const dismiss = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest('[role="menu"]')) close()
    }
    window.addEventListener('resize', close)
    document.addEventListener('scroll', dismiss, true)
    return () => { window.removeEventListener('resize', close); document.removeEventListener('scroll', dismiss, true) }
  }, [menu])
  const open = (target: T, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, x: number, y: number) => {
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus()
    setMenu({ target, x, y, instanceId: performance.now() })
  }
  const bind = (target: T) => ({
    'aria-haspopup': 'menu' as const,
    onContextMenu: (event: MouseEvent<HTMLElement>) => open(target, event, event.clientX, event.clientY),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.nativeEvent.isComposing || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return
      const bounds = event.currentTarget.getBoundingClientRect()
      open(target, event, bounds.left + 12, bounds.bottom)
    },
  })
  return { menu, bind, close }
}

export function ContextMenu({ x, y, title, label, onClose, children }: {
  x: number; y: number; title: string; label: string; onClose: () => void; children: ReactNode
}) {
  return <ViewportPortal><MenuSurface label={label} className="aw-context-menu" style={{ left: x, top: y }} onClose={onClose}>
    <div className="aw-menu-title">{title}</div>
    {children}
  </MenuSurface></ViewportPortal>
}
