import React from 'react'
import { Route, BookOpen, Lightbulb, Shapes } from 'lucide-react'
import type { PlotSketchSummary, PlotSketchLibrary } from '../../global'

export function displayTitle(sketch: PlotSketchSummary): string {
  return sketch.title || sketch.displayTitle || '无标题草图'
}


export function sketchTypeIcon(type: string): React.ReactNode {
  if (type === '剧情') return <Route size={14} />
  if (type === '设定') return <BookOpen size={14} />
  if (type === '灵感') return <Lightbulb size={14} />
  return <Shapes size={14} />
}

export function nextSketchTitle(library: PlotSketchLibrary, chainId: string): string {
  const names = new Set(library.sketches.filter(item => item.chainId === chainId).map(item => item.title))
  let index = 1
  while (names.has(`草图 ${index}`)) index++
  return `草图 ${index}`
}
