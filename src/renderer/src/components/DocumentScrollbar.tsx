import React, { useRef, useState } from 'react'
import { WRITING_SCROLLBAR_INSET, WRITING_SCROLLBAR_MIN_THUMB } from './writing-layout'

export interface DocumentScrollMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

// Keep long manuscripts easy to grab while mapping the entire rail to the
// entire document, including when the minimum thumb length is in effect.
export function DocumentScrollbar({ scrollTop, scrollHeight, clientHeight, onScroll, controls }: DocumentScrollMetrics & {
  onScroll: (top: number) => void
  controls: string
}) {
  const dragRef = useRef<{ pointerId: number; y: number; top: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const maximum = Math.max(0, scrollHeight - clientHeight)
  const railHeight = Math.max(0, clientHeight - WRITING_SCROLLBAR_INSET * 2)
  const thumbHeight = Math.min(railHeight, Math.max(WRITING_SCROLLBAR_MIN_THUMB, railHeight * clientHeight / Math.max(1, scrollHeight)))
  const travel = railHeight - thumbHeight
  const top = maximum > 0 ? Math.min(maximum, Math.max(0, scrollTop)) / maximum * travel : 0
  const scrollTo = (value: number) => onScroll(Math.min(maximum, Math.max(0, value)))
  const release = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
  }

  if (maximum <= 0 || railHeight <= 0) return null

  return <div className="document-scrollbar" data-dragging={dragging} role="scrollbar" tabIndex={0}
    aria-label="文档滚动条" aria-controls={controls} aria-orientation="vertical"
    aria-valuemin={0} aria-valuemax={Math.round(maximum)} aria-valuenow={Math.round(Math.min(maximum, Math.max(0, scrollTop)))}
    onWheel={event => {
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? clientHeight : 1
      scrollTo(scrollTop + event.deltaY * unit)
    }}
    onKeyDown={event => {
      const delta = event.key === 'ArrowDown' ? 40 : event.key === 'ArrowUp' ? -40 : event.key === 'PageDown' ? clientHeight * .9 : event.key === 'PageUp' ? -clientHeight * .9 : null
      if (delta !== null) scrollTo(scrollTop + delta)
      else if (event.key === 'Home') scrollTo(0)
      else if (event.key === 'End') scrollTo(maximum)
      else return
      event.preventDefault()
    }}
    onPointerDown={event => {
      if (event.button !== 0 || travel <= 0) return
      event.preventDefault()
      const y = event.clientY - event.currentTarget.getBoundingClientRect().top
      const thumbHit = y >= top && y <= top + thumbHeight
      const initialTop = thumbHit ? scrollTop : Math.min(travel, Math.max(0, y - thumbHeight / 2)) / travel * maximum
      if (!thumbHit) scrollTo(initialTop)
      dragRef.current = { pointerId: event.pointerId, y: event.clientY, top: initialTop }
      event.currentTarget.setPointerCapture(event.pointerId)
      setDragging(true)
    }}
    onPointerMove={event => {
      const drag = dragRef.current
      if (drag?.pointerId === event.pointerId && travel > 0) scrollTo(drag.top + (event.clientY - drag.y) / travel * maximum)
    }}
    onPointerUp={event => {
      release(event)
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    }}
    onPointerCancel={release} onLostPointerCapture={release}
  >
    <div className="document-scrollbar-thumb" style={{ height: thumbHeight, transform: `translateY(${top}px)` }} />
  </div>
}
