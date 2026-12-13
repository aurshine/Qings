import { StateEffect, StateField, type ChangeDesc, type Text } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import type { ManuscriptAnnotation } from '../../../../shared/manuscript-annotations'

export function annotationRange(doc: Text, from: number, to: number) {
  const line = doc.lineAt(from)
  return { from, quote: doc.sliceString(from, to), line: line.number, column: from - line.from + 1 }
}

export function trackAnnotation(item: ManuscriptAnnotation, doc: Text, changes?: ChangeDesc): ManuscriptAnnotation {
  if (item.detached) return item
  let from = item.from, to = from + item.quote.length
  if (changes && to <= changes.length) {
    from = changes.mapPos(from, 1)
    to = changes.mapPos(to, -1)
  } else if (to > doc.length || doc.sliceString(from, to) !== item.quote) {
    // Reopening without a change history cannot distinguish identical passages.
    return { ...item, detached: true }
  }
  if (from >= to) return { ...item, detached: true }
  const range = annotationRange(doc, from, to)
  if (!range.quote.trim()) return { ...item, detached: true }
  if (from === item.from && range.quote === item.quote && range.line === item.line && range.column === item.column) return item
  return { ...item, ...range }
}

export const setAnnotations = StateEffect.define<readonly ManuscriptAnnotation[]>()
export const annotationMarks = StateField.define({
  create: () => Decoration.none,
  update(marks, transaction) {
    for (const effect of transaction.effects) if (effect.is(setAnnotations)) {
      return Decoration.set(effect.value.flatMap(item => {
        const end = item.from + item.quote.length
        if (item.detached || item.resolved || end > transaction.newDoc.length ||
            transaction.newDoc.sliceString(item.from, end) !== item.quote) return []
        return [Decoration.mark({ class: 'cm-annotation', attributes: { 'data-annotation': item.id } }).range(item.from, end)]
      }), true)
    }
    return marks.map(transaction.changes)
  },
  provide: field => EditorView.decorations.from(field),
})
