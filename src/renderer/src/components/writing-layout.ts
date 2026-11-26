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

// The editor owns the document layout; reading only adapts these same rules to CSS.
export function writingLayoutOptions(content: string, preferences: WritingPreferences, lineCount = writingSourceLineCount(content)) {
  return {
    fontSize: preferences.fontSize,
    lineHeight: Math.round(preferences.fontSize * preferences.lineHeight),
    fontFamily: writingFont(preferences.font).family,
    fontWeight: 'normal',
    letterSpacing: preferences.letterSpacing,
    lineNumbers: preferences.showLineNumbers ? 'on' as const : 'off' as const,
    lineNumbersMinChars: Math.max(3, String(lineCount).length),
    lineDecorationsWidth: WRITING_GUTTER_GAP,
    wordWrap: 'on' as const,
    wrappingStrategy: 'advanced' as const,
    wrappingIndent: 'none' as const,
    tabSize: 4,
    padding: { top: 48, bottom: 64 },
    scrollbar: { vertical: 'visible' as const, horizontal: 'hidden' as const, verticalScrollbarSize: WRITING_SCROLLBAR_WIDTH, verticalSliderSize: WRITING_SCROLLBAR_WIDTH, useShadows: false, verticalHasArrows: false }
  }
}

export function writingLayoutStyle(content: string, preferences: WritingPreferences, lineCount?: number): CSSProperties {
  const options = writingLayoutOptions(content, preferences, lineCount)
  return {
    ...writingCanvasStyle(preferences),
    fontSize: options.fontSize,
    lineHeight: `${options.lineHeight}px`,
    fontFamily: options.fontFamily,
    fontWeight: options.fontWeight,
    letterSpacing: options.letterSpacing,
    tabSize: options.tabSize,
    '--writing-line-height': `${options.lineHeight}px`,
    '--writing-padding-top': `${options.padding.top}px`,
    '--writing-padding-bottom': `${options.padding.bottom}px`,
    '--writing-gutter-gap': `${options.lineDecorationsWidth}px`,
    '--writing-scrollbar-width': `${options.scrollbar.verticalScrollbarSize}px`,
    '--writing-scrollbar-inset': `${WRITING_SCROLLBAR_INSET}px`,
    '--writing-scrollbar-min-thumb': `${WRITING_SCROLLBAR_MIN_THUMB}px`,
    '--writing-gutter-width': options.lineNumbers === 'on'
      ? `calc(round(nearest, ${options.lineNumbersMinChars}ch, 1px) + ${options.lineDecorationsWidth}px)` : `${options.lineDecorationsWidth}px`,
    '--writing-text-width': undefined
  } as CSSProperties
}
