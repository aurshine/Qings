import React, { useEffect, useState, type RefObject } from 'react'
import type { PlotSketchChain } from '../../global'

export function usePlotDragOrder(activeChain: PlotSketchChain | null | undefined, enabled: boolean, listScrollRef: RefObject<HTMLDivElement | null>, setChainOrder: (ids: string[]) => Promise<void>, beforeDrag: () => void, scopeKey: string) {
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragInsertIndex, setDragInsertIndex] = useState<number | null>(null)
  useEffect(() => { setDraggedId(null); setDragInsertIndex(null) }, [scopeKey])
  const moveDraggedTo = async (position: number) => {
    if (!activeChain || !draggedId) return
    const sourceIndex = activeChain.sketchIds.indexOf(draggedId)
    if (sourceIndex < 0) return
    const order = activeChain.sketchIds.filter(id => id !== draggedId)
    const targetIndex = Math.max(0, Math.min(
      position - (sourceIndex < position ? 1 : 0),
      order.length,
    ))
    order.splice(targetIndex, 0, draggedId)
    setDraggedId(null)
    setDragInsertIndex(null)
    if (order.some((id, index) => id !== activeChain.sketchIds[index])) {
      await setChainOrder(order)
    }
  }

  const startDragging = (event: React.DragEvent<HTMLDivElement>, sketchId: string) => {
    if (!activeChain || !enabled) {
      event.preventDefault()
      return
    }
    beforeDrag()
    setDraggedId(sketchId)
    setDragInsertIndex(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', sketchId)
  }

  const updateDragPosition = (event: React.DragEvent<HTMLElement>, index: number) => {
    if (!draggedId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const bounds = event.currentTarget.getBoundingClientRect()
    const position = event.clientY < bounds.top + bounds.height / 2 ? index : index + 1
    setDragInsertIndex(current => current === position ? current : position)
  }

  const updateGapPosition = (event: React.DragEvent<HTMLDivElement>, position: number) => {
    if (!draggedId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDragInsertIndex(current => current === position ? current : position)
  }

  const dropDraggedAt = (event: React.DragEvent<HTMLElement>, position?: number) => {
    if (!draggedId) return
    event.preventDefault()
    event.stopPropagation()
    const nextPosition = position ?? dragInsertIndex
    if (nextPosition !== null) void moveDraggedTo(nextPosition)
  }

  const finishDragging = () => {
    setDraggedId(null)
    setDragInsertIndex(null)
  }

  const autoScrollWhileDragging = (event: React.DragEvent<HTMLDivElement>) => {
    if (!draggedId || !listScrollRef.current) return
    event.preventDefault()
    const bounds = listScrollRef.current.getBoundingClientRect()
    const edgeSize = Math.min(96, bounds.height * 0.18)
    const topDistance = event.clientY - bounds.top
    const bottomDistance = bounds.bottom - event.clientY
    const maxStep = 22
    if (topDistance < edgeSize) {
      listScrollRef.current.scrollTop -= Math.ceil(maxStep * (1 - Math.max(0, topDistance) / edgeSize))
    } else if (bottomDistance < edgeSize) {
      listScrollRef.current.scrollTop += Math.ceil(maxStep * (1 - Math.max(0, bottomDistance) / edgeSize))
    }
  }

  return { draggedId, dragInsertIndex, setDragInsertIndex, startDragging, updateDragPosition, updateGapPosition, dropDraggedAt, finishDragging, autoScrollWhileDragging }
}
