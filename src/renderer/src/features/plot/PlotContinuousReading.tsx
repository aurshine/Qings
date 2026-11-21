import React, { useCallback, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { PlotSketchSummary } from '../../../../shared/app-contracts'
import type { WritingPreferences } from '../../../../shared/manuscript'
import { Button } from '../../components/ui/controls'
import { PlotSketchReading } from './PlotSketchReading'
import { writingCanvasStyle } from '../../components/writing-layout'

interface Props {
  rootPath: string
  sketches: PlotSketchSummary[]
  preferences: WritingPreferences
  scrollElement: React.RefObject<HTMLDivElement | null>
  active?: boolean
  fullPage?: boolean
  onSelect: (id: string) => void
  onContextMenu?: (event: React.MouseEvent<HTMLElement>, sketch: PlotSketchSummary) => void
}

function ReadingItem({ sketch, position, fullPage, rootPath, preferences, active, onSelect, onContextMenu }: Omit<Props, 'sketches' | 'scrollElement'> & { sketch: PlotSketchSummary; position: number }) {
  return <article className={`plot-reader-continuous${fullPage ? ' full-page' : ''}`} style={writingCanvasStyle(preferences)} data-reading-sketch={sketch.id} onContextMenu={event => onContextMenu?.(event, sketch)}>
    {fullPage && <div className="mb-3 flex items-center gap-2 text-xs aw-text-muted"><span>{String(position + 1).padStart(2, '0')}</span><span>·</span><span>{sketch.type}</span><span>·</span></div>}
    <Button className="plot-reader-continuous-title" onClick={() => onSelect(sketch.id)}>{sketch.title || sketch.displayTitle || '无标题草图'}</Button>
    <PlotSketchReading rootPath={rootPath} sketch={sketch} preferences={preferences} active={active} />
  </article>
}

// Short lists keep their simple DOM. Only long continuous reading needs measurement/windowing.
export function PlotContinuousReading(props: Props) {
  return props.sketches.length <= 24 ? <>{props.sketches.map((sketch, position) => <ReadingItem key={sketch.id} {...props} sketch={sketch} position={position} />)}</>
    : <WindowedReading {...props} />
}

function WindowedReading({ sketches, scrollElement, active = true, ...props }: Props) {
  const heights = useRef(new Map<string, number>())
  const getKey = useCallback((index: number) => sketches[index].id, [sketches])
  const virtual = useVirtualizer({
    count: sketches.length, getScrollElement: () => scrollElement.current,
    initialRect: { width: 340, height: 700 },
    getItemKey: getKey, estimateSize: () => 600, overscan: 2,
    measureElement: element => {
      const id = element.getAttribute('data-resource-id')!
      const height = element.getBoundingClientRect().height
      if (active && height > 0) heights.current.set(id, height)
      return heights.current.get(id) ?? 600
    },
  })
  return <div data-reading-window style={{ height: virtual.getTotalSize(), width: '100%', position: 'relative', flexShrink: 0 }}>
    {virtual.getVirtualItems().map(item => <div key={item.key} data-index={item.index} data-resource-id={sketches[item.index].id} ref={virtual.measureElement}
      style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${item.start}px)` }}>
      <ReadingItem {...props} active={active} sketch={sketches[item.index]} position={item.index} />
    </div>)}
  </div>
}
