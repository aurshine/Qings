import { invertedEffects } from '@codemirror/commands'
import { MapMode, RangeSet, RangeValue, StateEffect, StateField, type EditorState, type Range, type Text } from '@codemirror/state'

class SourceLineBreak extends RangeValue {
  readonly startSide = 1
  readonly endSide = 1
  readonly mapMode = MapMode.TrackAfter

  constructor(readonly separator: string) { super() }
}

const restoreLineBreaks = StateEffect.define<RangeSet<SourceLineBreak>>({
  map: (breaks, changes) => breaks.map(changes),
})

const lineEndings = StateField.define({
  create: () => ({ source: '', preferred: '\n', overrides: RangeSet.empty as RangeSet<SourceLineBreak> }),
  update(value, transaction) {
    if (!transaction.docChanged) return value
    let overrides = value.overrides.map(transaction.changes)
    for (const effect of transaction.effects) {
      if (effect.is(restoreLineBreaks)) {
        const restored: Range<SourceLineBreak>[] = []
        effect.value.between(0, transaction.newDoc.length, (from, to, value) => { restored.push(value.range(from, to)) })
        overrides = overrides.update({ add: restored, sort: true })
      }
    }
    const source = serialize(transaction.newDoc, value.preferred, overrides)
    return { preferred: value.preferred, overrides, source }
  },
})

export function sourceLineEndings(source: string) {
  const preferred = source.includes('\r\n') ? '\r\n' : source.includes('\n') || !source.includes('\r') ? '\n' : '\r'
  const overrides: Range<SourceLineBreak>[] = []
  let extra = 0
  for (const match of source.matchAll(/\r\n|\r|\n/g)) {
    const separator = match[0]
    // CodeMirror positions count each newline as one character.
    if (separator !== preferred) overrides.push(new SourceLineBreak(separator).range(match.index - extra))
    extra += separator.length - 1
  }
  return [lineEndings.init(() => ({ source, preferred, overrides: RangeSet.of(overrides) })), invertedEffects.of(transaction => {
    const { overrides } = transaction.startState.field(lineEndings)
    if (overrides.size === 0) return []
    const deleted: Range<SourceLineBreak>[] = []
    transaction.changes.iterChangedRanges((from, to) => {
      overrides.between(from, to, (position, _, value) => {
        if (position < to) deleted.push(value.range(position))
      })
    })
    return deleted.length ? [restoreLineBreaks.of(RangeSet.of(deleted))] : []
  })]
}

/** Selection, annotation and layout transactions share the last serialized source. */
export function editorSource(state: EditorState) {
  return state.field(lineEndings).source
}

function serialize(doc: Text, preferred: string, overrides: RangeSet<SourceLineBreak>) {
  if (overrides.size === 0) return doc.sliceString(0, doc.length, preferred)

  const parts: string[] = []
  const breaks = overrides.iter()
  const cursor = doc.iter()
  let position = 0
  while (!cursor.next().done) {
    if (cursor.lineBreak) {
      let separator = preferred
      if (breaks.value && breaks.from === position) {
        separator = breaks.value.separator
        breaks.next()
      }
      // Adjacent CR and LF would otherwise serialize as a single logical break.
      parts.push(separator === '\n' && parts.at(-1) === '\r' ? '\r\n' : separator)
    } else parts.push(cursor.value)
    position += cursor.value.length
  }
  return parts.join('')
}
