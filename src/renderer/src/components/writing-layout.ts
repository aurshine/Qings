import type { CSSProperties } from 'react'
import type { WritingPreferences } from '../../../shared/manuscript'
import { writingFont } from '../../../shared/writing-fonts'

const WRITING_SCROLLBAR_WIDTH = 10
export const WRITING_SCROLLBAR_INSET = 4
export const WRITING_SCROLLBAR_MIN_THUMB = 80
const WRITING_GUTTER_GAP = 20

export function writingCanvasStyle(preferences: WritingPreferences): CSSProperties {
  return {
    '--writing-document-width': `${preferences.documentWidth}px`,
    '--writing-document-margin': preferences.canvasAlignment === 'center' ? 'auto' : '0 auto',
    '--writing-document-center-factor': preferences.canvasAlignment === 'center' ? 0.5 : 0,
  } as CSSProperties
}

export function writingSourceLineCount(content: string): number {
  let count = 1
  for (let index = 0; index < content.length; index++) {
    const code = content.charCodeAt(index)
    if (code === 10) count++
    else if (code === 13) { count++; if (content.charCodeAt(index + 1) === 10) index++ }
  }
  return count
}

export function writingLayoutStyle(preferences: WritingPreferences, lineCount = 1): CSSProperties {
  const lineHeight = Math.round(preferences.fontSize * preferences.lineHeight) + 'px'
  const gutterDigits = Math.max(3, String(lineCount).length)
  return {
    ...writingCanvasStyle(preferences),
    fontSize: preferences.fontSize,
    lineHeight,
    fontFamily: writingFont(preferences.font).family,
    fontWeight: 'normal',
    letterSpacing: preferences.letterSpacing,
    tabSize: 4,
    '--writing-line-height': lineHeight,
    '--writing-padding-top': '48px',
    '--writing-padding-bottom': '64px',
    '--writing-gutter-gap': WRITING_GUTTER_GAP + 'px',
    '--writing-scrollbar-width': WRITING_SCROLLBAR_WIDTH + 'px',
    '--writing-scrollbar-inset': WRITING_SCROLLBAR_INSET + 'px',
    '--writing-scrollbar-min-thumb': WRITING_SCROLLBAR_MIN_THUMB + 'px',
    '--writing-gutter-width': preferences.showLineNumbers
      ? `calc(round(nearest, ${gutterDigits}ch, 1px) + ${WRITING_GUTTER_GAP}px)` : `${WRITING_GUTTER_GAP}px`,
  } as CSSProperties
}
