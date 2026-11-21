import { useEffect, useRef, type RefObject } from 'react'

export function useDismissableLayer(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, trigger?: RefObject<HTMLElement | null>, containsTarget?: (target: Node) => boolean) {
  const close = useRef(onClose)
  close.current = onClose
  const contains = useRef(containsTarget)
  contains.current = containsTarget
  useEffect(() => {
    if (!open) return
    const surface = ref.current
    const pointer = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node) && !trigger?.current?.contains(event.target as Node) && !contains.current?.(event.target as Node)) close.current() }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault(); event.stopPropagation(); close.current(); trigger?.current?.focus()
      }
    }
    document.addEventListener('pointerdown', pointer)
    surface?.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', pointer); surface?.removeEventListener('keydown', key) }
  }, [open, ref, trigger])
}
