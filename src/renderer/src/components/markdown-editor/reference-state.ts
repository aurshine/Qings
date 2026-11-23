import { StateEffect, StateField, type ChangeDesc, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import type { SelectedTextContext } from '../../global'
import { sourceLineRange, validSourceSelection } from './editor-contract'
import { editorSource } from './source-text'

export const setReference = StateEffect.define<SelectedTextContext | null>()

/** Map source lines through edits, never search for possibly repeated text. */
export function mapReference(context: SelectedTextContext | null, before: EditorState, after: EditorState, changes: ChangeDesc): SelectedTextContext | null {
  if (!context || !validSourceSelection(editorSource(before), context)) return null
  const start = before.doc.line(context.offset).from
  const end = before.doc.line(context.offset + context.limit - 1).to
  let lost = false
  changes.iterChangedRanges((from, to, fromB, toB) => {
    // A wider replacement has no reliable correspondence to this subrange.
    // An exact replacement can keep the range if it supplies new text.
    if (from <= start && to >= end && (from < start || to > end || fromB === toB)) lost = true
  })
  if (lost) return null
  // Include typing at either edge of the referenced source lines.
  const from = changes.mapPos(start, -1), to = changes.mapPos(end, 1)
  if (from >= to) return null
  const first = after.doc.lineAt(from).number
  const last = after.doc.lineAt(to - 1).number
  const source = editorSource(after)
  const range = sourceLineRange(source, first, last)
  if (!range?.text.trim()) return null
  if (range.text === context.text && range.startOffset === context.startOffset && range.endOffset === context.endOffset && range.offset === context.offset && range.limit === context.limit) return context
  return { ...context, ...range }
}

function referenceValue(context: SelectedTextContext | null): { context: SelectedTextContext | null; decorations: DecorationSet } {
  return { context, decorations: Decoration.none }
}

export const references = StateField.define({
  create: () => referenceValue(null),
  update(value, transaction) {
    let context = transaction.docChanged ? mapReference(value.context, transaction.startState, transaction.state, transaction.changes) : value.context
    for (const effect of transaction.effects) if (effect.is(setReference)) context = effect.value
    if (context === value.context && !transaction.docChanged) return value
    const marks = []
    if (context) for (let line = context.offset; line < context.offset + context.limit; line++) {
      const { from, to } = transaction.state.doc.line(line)
      if (from < to) marks.push(Decoration.mark({ class: 'selected-text-highlight' }).range(from, to))
    }
    return { context, decorations: Decoration.set(marks) }
  },
  provide: field => EditorView.decorations.from(field, value => value.decorations),
})
