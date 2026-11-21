import React, { createContext, useContext, useId, useLayoutEffect, useRef } from 'react'
import { useDismissableLayer } from './useDismissableLayer'

const MenuGroup = createContext<string | null>(null)

export function MenuSurface({ children, onClose, className = '', style, label, triggerRef, anchor, focusOnOpen = true, closeOnSelect = true, placement = 'side' }: {
  children: React.ReactNode; onClose: () => void; className?: string; style?: React.CSSProperties; label: string; triggerRef?: React.RefObject<HTMLElement | null>; anchor?: HTMLElement; focusOnOpen?: boolean; closeOnSelect?: boolean; placement?: 'side' | 'bottom'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const parentGroup = useContext(MenuGroup)
  const id = useId()
  const group = parentGroup ?? id
  useDismissableLayer(ref, true, onClose, triggerRef, target => target instanceof Element && target.closest('[data-menu-group]')?.getAttribute('data-menu-group') === group)
  useLayoutEffect(() => {
    const surface = ref.current
    const items = surface?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    items?.forEach(item => { if (!item.hasAttribute('role')) item.setAttribute('role', 'menuitem'); item.tabIndex = -1 })
    if (focusOnOpen && (document.activeElement === triggerRef?.current || document.activeElement === surface)) items?.[0]?.focus()
    if (surface && getComputedStyle(surface).position === 'fixed') {
      const rect = surface.getBoundingClientRect()
      const trigger = anchor?.getBoundingClientRect()
      const left = trigger ? placement === 'bottom' ? trigger.left : trigger.right + rect.width + 8 <= window.innerWidth ? trigger.right : trigger.left - rect.width : rect.left
      const top = trigger && placement === 'bottom' ? trigger.bottom + rect.height + 6 <= window.innerHeight ? trigger.bottom + 6 : trigger.top - rect.height - 6 : trigger?.top ?? rect.top
      surface.style.left = `${Math.max(8, Math.min(left, window.innerWidth - rect.width - 8))}px`
      surface.style.top = `${Math.max(8, Math.min(top, window.innerHeight - rect.height - 8))}px`
    }
  }, [children, focusOnOpen, triggerRef, anchor, placement])
  useLayoutEffect(() => {
    const surface = ref.current
    const previous = document.activeElement as HTMLElement | null
    if (focusOnOpen) (surface?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? surface)?.focus()
    return () => { if (surface?.contains(document.activeElement) && previous?.isConnected) previous.focus() }
  }, [])
  return <MenuGroup.Provider value={group}><div ref={ref} role="menu" tabIndex={-1} data-menu-group={group} aria-label={label} className={`aw-popover aw-menu ${className}`} style={style} onKeyDown={event => {
    if ((event.target as HTMLElement).closest('[role="menu"]') !== event.currentTarget) return
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Tab') { onClose(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }} onClick={event => { if (closeOnSelect && (event.target as HTMLElement).closest('[role="menu"]') === event.currentTarget && (event.target as HTMLElement).closest('button:not(:disabled)')) onClose() }}>{children}</div></MenuGroup.Provider>
}
