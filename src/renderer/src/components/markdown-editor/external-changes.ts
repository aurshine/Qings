import { Text, type ChangeSpec, type EditorState } from '@codemirror/state'
import { diffLines } from 'diff'

// Keep unchanged lines between separate tool edits available as source anchors.
// Bound diff work for wholesale rewrites; those use a single replacement.
const DIFF_TIMEOUT_MS = 40

export function externalDocumentChanges(state: EditorState, incoming: Text) {
  const before = state.doc.toString(), after = incoming.toString()
  const changes: ChangeSpec[] = []
  const replace = (from: number, to: number, insert: string) => {
    let start = 0, end = insert.length
    while (from < to && start < end && before[from] === insert[start]) { from++; start++ }
    while (to > from && end > start && before[to - 1] === insert[end - 1]) { to--; end-- }
    if (from !== to || start !== end) changes.push({ from, to, insert: Text.of(insert.slice(start, end).split('\n')) })
  }
  const parts = diffLines(before, after, { timeout: DIFF_TIMEOUT_MS })
  if (!parts) replace(0, before.length, after)
  else {
    let position = 0, start = 0, removed = 0, insert = ''
    const flush = () => { if (removed || insert) replace(start, start + removed, insert); removed = 0; insert = '' }
    for (const part of parts) {
      if (!part.added && !part.removed) { flush(); position += part.value.length; start = position }
      else if (part.removed) { removed += part.value.length; position += part.value.length }
      else insert += part.value
    }
    flush()
  }
  return state.changes(changes)
}
