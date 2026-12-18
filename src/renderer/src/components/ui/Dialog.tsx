import React, { useId, useLayoutEffect, useRef } from 'react'
import ViewportPortal from '../ViewportPortal'

const dialogStack: HTMLElement[] = []
const focusable = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

export function Dialog({ open, title, children, footer, onClose, initialFocusRef, role = 'dialog' }: {
  open: boolean; title: string; children: React.ReactNode; footer?: React.ReactNode; onClose: () => void
  initialFocusRef?: React.RefObject<HTMLElement | null>; role?: 'dialog' | 'alertdialog'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useModalFocus(ref, open, onClose, initialFocusRef)
  if (!open) return null
  return <ViewportPortal><div className="aw-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={ref} role={role} aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="aw-dialog">
      <header className="aw-dialog-header"><h2 id={titleId}>{title}</h2></header>
      <div className="aw-dialog-body">{children}</div>
      {footer && <footer className="aw-dialog-footer">{footer}</footer>}
    </div>
  </div></ViewportPortal>
}

export function useModalFocus(ref: React.RefObject<HTMLElement | null>, open: boolean, onClose: () => void, initialFocusRef?: React.RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useLayoutEffect(() => {
    if (!open || !ref.current) return
    const surface = ref.current
    const previous = document.activeElement as HTMLElement | null
    const siblings = Array.from(document.body.children).filter(element => element instanceof HTMLElement && !element.contains(surface)) as HTMLElement[]
    const inertStates = siblings.map(element => element.inert)
    siblings.forEach(element => { element.inert = true })
    dialogStack.push(surface)
    const targets = () => Array.from(surface.querySelectorAll<HTMLElement>(focusable)).filter(element => element.getClientRects().length > 0)
    const focus = () => (initialFocusRef?.current ?? targets()[0] ?? surface).focus()
    focus()
    const frame = requestAnimationFrame(focus)
    const keepFocus = (event: FocusEvent) => {
      if (dialogStack.at(-1) === surface && !surface.contains(event.target as Node)) focus()
    }
    const keydown = (event: KeyboardEvent) => {
      if (dialogStack.at(-1) !== surface || event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        if (event.target instanceof Element && event.target.closest('[role="combobox"][aria-expanded="true"]')) return
        event.preventDefault(); event.stopPropagation(); closeRef.current(); return
      }
      if (event.key !== 'Tab') return
      const items = targets()
      const index = items.indexOf(document.activeElement as HTMLElement)
      if (!items.length) { event.preventDefault(); surface.focus() }
      else if (event.shiftKey ? index <= 0 : index < 0 || index === items.length - 1) {
        event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0].focus()
      }
    }
    document.addEventListener('focusin', keepFocus)
    document.addEventListener('keydown', keydown, true)
    return () => {
      cancelAnimationFrame(frame)
      dialogStack.splice(dialogStack.indexOf(surface), 1)
      document.removeEventListener('focusin', keepFocus)
      document.removeEventListener('keydown', keydown, true)
      siblings.forEach((element, index) => { element.inert = inertStates[index] })
      if (previous?.isConnected) previous.focus()
    }
  }, [open, ref, initialFocusRef])
}
