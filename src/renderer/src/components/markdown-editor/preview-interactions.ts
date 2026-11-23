import { EditorView, Decoration, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type { Range } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'

class Divider extends WidgetType {
  toDOM() {
    const divider = document.createElement('hr')
    divider.className = 'cm-divider-widget'
    return divider
  }
}

const divider = Decoration.replace({ widget: new Divider() })
const dividerLine = Decoration.line({ class: 'cm-divider-preview' })
const quoteLine = Decoration.line({ class: 'cm-quote-preview' })
const quoteMarker = Decoration.replace({})

class TaskCheckbox extends WidgetType {
  constructor(private from: number, private to: number, private checked: boolean, private readOnly: boolean) { super() }
  eq(other: TaskCheckbox) { return this.from === other.from && this.to === other.to && this.checked === other.checked && this.readOnly === other.readOnly }
  toDOM(view: EditorView) {
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'; checkbox.checked = this.checked; checkbox.disabled = this.readOnly
    checkbox.setAttribute('aria-label', '任务完成状态')
    checkbox.addEventListener('change', () => {
      if (view.state.readOnly) { checkbox.checked = this.checked; return }
      view.dispatch({ changes: { from: this.from, to: this.to, insert: checkbox.checked ? '[x]' : '[ ]' } })
    })
    return checkbox
  }
  ignoreEvent() { return true }
}

/** Line previews and interactions layered on the Markdown syntax tree. */
export const previewInteractions = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = this.build(view) }
  update(update: ViewUpdate) {
    if (update.docChanged || update.selectionSet || syntaxTree(update.startState) !== syntaxTree(update.state) || update.transactions.some(transaction => transaction.reconfigured)) this.decorations = this.build(update.view)
  }
  build(view: EditorView) {
    const marks: Range<Decoration>[] = []
    const { state } = view
    const active = (from: number, to: number) => state.selection.ranges.some(range => state.doc.lineAt(range.from).from <= to && state.doc.lineAt(range.to > range.from ? range.to - 1 : range.to).to >= from)
    let lastQuotedLine = 0
    syntaxTree(state).iterate({ enter: node => {
      if (node.name === 'HorizontalRule' && !active(node.from, node.to)) {
        marks.push(dividerLine.range(state.doc.lineAt(node.from).from), divider.range(node.from, node.to))
      }
      if (node.name === 'Blockquote') {
        const first = state.doc.lineAt(node.from).number
        const last = state.doc.lineAt(node.to - 1).number
        for (let line = Math.max(first, lastQuotedLine + 1); line <= last; line++) {
          marks.push(quoteLine.range(state.doc.line(line).from))
        }
        lastQuotedLine = Math.max(lastQuotedLine, last)
      }
      if (node.name === 'QuoteMark' && !active(node.from, node.to)) {
        const end = state.sliceDoc(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to
        marks.push(quoteMarker.range(node.from, end))
      }
      if (node.name === 'ListMark') {
        const line = state.doc.lineAt(node.from)
        if (!active(node.from, node.to)) marks.push(Decoration.line({ class: 'cm-list-preview', attributes: { 'data-list-marker': state.sliceDoc(node.from, node.to).replace(/[-+*]/g, '•') } }).range(line.from))
      }
      if (node.name === 'TaskMarker' && !active(node.from, node.to)) marks.push(Decoration.replace({ widget: new TaskCheckbox(node.from, node.to, /x/i.test(state.sliceDoc(node.from, node.to)), state.readOnly) }).range(node.from, node.to))
    } })
    return Decoration.set(marks.sort((left, right) => left.from - right.from), true)
  }
}, { decorations: plugin => plugin.decorations })
