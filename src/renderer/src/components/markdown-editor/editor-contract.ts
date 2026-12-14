import type { ChangeDesc, Text } from '@codemirror/state'
import type { ManuscriptAnnotation } from '../../../../shared/manuscript-annotations'
import type { WritingPreferences } from '../../../../shared/manuscript'
import type { SelectedTextContext } from '../../global'

export interface EditorCommand { action: 'find' | 'replace' | 'jump'; line?: number; annotationId?: string; request: number }
export interface EditorViewState { format: 'body-lines-v1'; headLine: number; headColumn: number; scrollTop: number }
export interface MarkdownEditorProps {
  viewRef?: { current: import('@codemirror/view').EditorView | null }
  content: string
  onChange: (value: string) => void
  rootPath: string | null
  filePath: string | null
  sessionId?: string
  editRevision?: number
  readOnly?: boolean
  preferences: WritingPreferences
  bgImage?: string | null
  editorLabel?: string
  onComposingChange?: (composing: boolean) => void
  onBlur?: () => void
  selectedTextContext?: SelectedTextContext | null
  onSelectedTextChange?: (context: SelectedTextContext | null) => void
  annotations?: ManuscriptAnnotation[]
  onTrackAnnotations?: (doc: Text, changes: ChangeDesc, content: string) => void
  onAddAnnotation?: () => void
  onShowAnnotation?: (id: string) => void
  onSelectionCount?: (count: number) => void
  command?: EditorCommand | null
}

/** The source is the authority. Wrapping and hidden syntax do not create lines. */
export function sourceLineRange(source: string, first: number, last: number) {
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first) return null
  let line = 1, startOffset = 0, endOffset = source.length
  for (const match of source.matchAll(/\r\n|\r|\n/g)) {
    if (line === last) { endOffset = match.index; break }
    line++
    if (line === first) startOffset = match.index + match[0].length
  }
  if (line < last) return null
  const text = source.slice(startOffset, endOffset)
  return { text, startOffset, endOffset, offset: first, limit: last - first + 1 }
}

export function validSourceSelection(source: string, context: SelectedTextContext) {
  const range = sourceLineRange(source, context.offset, context.offset + context.limit - 1)
  return !!range && range.text === context.text && range.startOffset === context.startOffset && range.endOffset === context.endOffset
}
