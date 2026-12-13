import { Annotation, Compartment, EditorState, EditorSelection, type Extension } from '@codemirror/state'
import { EditorView, GutterMarker, gutter, keymap, drawSelection, highlightActiveLine } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { GFM } from '@lezer/markdown'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { search, searchKeymap, closeSearchPanel } from '@codemirror/search'
import { livePreviewPlugin, markdownStylePlugin, mouseSelectingField, collapseOnSelectionFacet, setMouseSelecting, tableEditorPlugin, editorTheme, linkPlugin, codeBlockField } from 'codemirror-live-markdown'
import { characterCount } from '../../../../shared/character-count'
import type { SelectedTextContext } from '../../global'
import type { MarkdownEditorProps, EditorViewState, EditorCommand } from './editor-contract'
import { sourceLineRange, validSourceSelection } from './editor-contract'
import { previewInteractions } from './preview-interactions'
import { EditorSearchPanel, openEditorSearch } from './search-panel'
import { externalDocumentChanges } from './external-changes'
import { annotationMarks, setAnnotations } from './annotation-state'
import { mapReference, references, setReference } from './reference-state'
import { editorSource, sourceLineEndings } from './source-text'

const externalChange = Annotation.define<boolean>()

class BodyLineNumber extends GutterMarker {
  constructor(readonly label: string) { super() }
  eq(other: BodyLineNumber) { return this.label === other.label }
  toDOM() { return document.createTextNode(this.label) }
}

function bodyLineSpacer(state: EditorState) {
  const count = state.doc.lines
  return '9'.repeat(Math.max(4, String(count).length))
}

const bodyLineNumbers = gutter({
  class: 'cm-lineNumbers',
  lineMarkerChange: update => update.docChanged,
  lineMarker(view, line) {
    const number = view.state.doc.lineAt(line.from).number
    return number > 0 ? new BodyLineNumber(String(number)) : null
  },
  initialSpacer: view => new BodyLineNumber(bodyLineSpacer(view.state)),
  updateSpacer(spacer, update) {
    const label = bodyLineSpacer(update.state)
    return spacer instanceof BodyLineNumber && spacer.label === label ? spacer : new BodyLineNumber(label)
  },
  domEventHandlers: { mousedown: (view, line, event) => {
    event.preventDefault()
    const sourceLine = view.state.doc.lineAt(line.from)
    view.dispatch({ selection: { anchor: sourceLine.from, head: sourceLine.to } }); view.focus(); return true
  } },
})
export class CodeMirrorAdapter {
  readonly view: EditorView
  private configuration = new Compartment()
  private composing = false
  private destroyed = false
  private tableEditing = false
  private get reference() { return this.view.state.field(references).context }
  private referenceProp: SelectedTextContext | null | undefined
  private mouseUp: () => void
  private props: MarkdownEditorProps
  private optionsKey = ''
  private linkClick: (event: MouseEvent) => void
  private tableFocus: (event: FocusEvent) => void
  private tableBlur: (event: FocusEvent) => void

  constructor(parent: HTMLElement, props: MarkdownEditorProps, private positionChanged: () => void) {
    this.props = props
    const changeGuard = this.changeGuard()
    this.view = new EditorView({ parent, state: this.createState(props, changeGuard) })
    this.mouseUp = () => {
      if (!this.destroyed) this.view.dispatch({ effects: setMouseSelecting.of(false) })
    }
    document.addEventListener('mouseup', this.mouseUp)
    this.linkClick = event => {
      const link = (event.target as Element).closest('a')
      if (!link) return
      event.preventDefault(); event.stopPropagation()
      const href = link.getAttribute('href') ?? ''
      if ((event.ctrlKey || event.metaKey) && /^https?:\/\//i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
      else { const position = this.view.posAtDOM(link); this.view.dispatch({ selection: { anchor: position } }); this.view.focus() }
    }
    this.view.dom.addEventListener('click', this.linkClick, true)
    this.tableFocus = event => {
      const cell = (event.target as Element).closest('td, th')
      const table = cell?.closest('.cm-table-editor')
      if (!cell || !table) return
      this.tableEditing = true; this.composing = true; this.props.onComposingChange?.(true)
      const start = this.view.state.doc.lineAt(this.view.posAtDOM(table)).number
      const row = cell.parentElement as HTMLTableRowElement
      const number = start + (row.parentElement?.tagName === 'THEAD' ? 0 : 2 + row.sectionRowIndex)
      const line = this.view.state.doc.line(Math.min(number, this.view.state.doc.lines))
      this.view.dispatch({ selection: { anchor: line.from, head: line.to } })
    }
    this.view.dom.addEventListener('focusin', this.tableFocus)
    this.tableBlur = event => {
      if (!(event.target as Element).closest('td, th')) return
      setTimeout(() => {
        if (this.destroyed) return
        const focusedCell = document.activeElement?.closest('td, th')
        if (focusedCell && this.view.dom.contains(focusedCell)) return
        this.tableEditing = false
        if (!this.view.composing) this.finishComposition()
      }, 0)
    }
    this.view.dom.addEventListener('blur', this.tableBlur, true)
    this.setReference(props.selectedTextContext ?? null)
    this.referenceProp = props.selectedTextContext
    if (props.annotations?.length) this.view.dispatch({ effects: setAnnotations.of(props.annotations) })
  }

  private options(props: MarkdownEditorProps): Extension[] {
    return [
      EditorState.readOnly.of(!!props.readOnly), EditorView.editable.of(!props.readOnly),
      EditorView.contentAttributes.of({ 'aria-label': props.editorLabel ?? 'Markdown 文档', 'aria-multiline': 'true', role: 'textbox' }),
      ...(props.preferences.showLineNumbers ? [bodyLineNumbers] : []),
      EditorView.theme({ '.cm-content': { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', padding: props.preferences.typewriterScroll ? '48px 0 50vh' : '48px 0 64px' }, '.cm-scroller': { fontFamily: 'inherit', overflow: 'auto' }, '.cm-gutters': { display: props.preferences.showLineNumbers ? 'flex' : 'none' } }),
    ]
  }

  private changeGuard() {
    return EditorState.transactionFilter.of(transaction => {
      if (!transaction.docChanged || transaction.annotation(externalChange)) return transaction
      return transaction.startState.readOnly ? [] : transaction
    })
  }

  private createState(props: MarkdownEditorProps, guard: Extension): EditorState {
    return EditorState.create({ doc: props.content, extensions: [
      sourceLineEndings(props.content), markdown({ extensions: [GFM] }),
      collapseOnSelectionFacet.of(true), mouseSelectingField, livePreviewPlugin, markdownStylePlugin,
      editorTheme, tableEditorPlugin(), linkPlugin({ openInNewTab: false }), codeBlockField({ copyButton: true }), previewInteractions,
      history(), drawSelection(), highlightActiveLine(), EditorView.lineWrapping,
      search({ top: true, createPanel: view => new EditorSearchPanel(view) }), keymap.of([{ key: 'Mod-h', scope: 'editor search-panel', run: view => openEditorSearch(view, true) }, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
      guard, references, annotationMarks, this.configuration.of(this.options(props)),
      EditorView.updateListener.of(update => {
        if (update.docChanged && update.startState.field(references).context !== update.state.field(references).context) this.props.onSelectedTextChange?.(update.state.field(references).context)
        if (update.docChanged && !update.transactions.some(transaction => transaction.annotation(externalChange))) {
          const content = editorSource(update.state)
          this.props.onChange(content)
          this.props.onTrackAnnotations?.(update.state.doc, update.changes, content)
          if (this.props.preferences.typewriterScroll && !this.composing && this.view.dom.contains(document.activeElement)) requestAnimationFrame(() => {
            if (!this.destroyed && this.view.dom.contains(document.activeElement)) this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.selection.main.head, { y: 'center' }) })
          })
        }
        if (update.selectionSet || update.docChanged) {
          const selection = update.state.selection.main
          this.props.onSelectionCount?.(characterCount(update.state.sliceDoc(selection.from, selection.to)))
          this.positionChanged()
        }
      }),
      EditorView.domEventHandlers({
        compositionstart: () => { this.composing = true; this.props.onComposingChange?.(true); return false },
        compositionend: () => { setTimeout(() => this.finishComposition(), 0); return false },
        mousedown: () => { this.view.dispatch({ effects: setMouseSelecting.of(true) }); return false },
        blur: () => { setTimeout(() => { if (!this.composing && !this.destroyed) this.props.onBlur?.() }, 0); return false },
        scroll: () => { this.positionChanged(); return false },
      }),
    ] })
  }

  private finishComposition() {
    if (this.destroyed) return
    if (this.tableEditing) return
    // CodeMirror processes the native final input before this task runs.
    this.props.onChange(editorSource(this.view.state))
    this.composing = false
    this.props.onComposingChange?.(false)
    if (this.props.annotations) this.view.dispatch({ effects: setAnnotations.of(this.props.annotations) })
    this.view.dispatch({ effects: this.configuration.reconfigure(this.options(this.props)) })
  }

  async settleInput() {
    if (this.destroyed) return
    const focused = document.activeElement
    if (this.view.dom.contains(focused) && focused instanceof HTMLElement) focused.blur()
    await new Promise(resolve => setTimeout(resolve, 0))
    if (this.view.composing) throw new Error('请先完成输入法候选，再保存或切换文档')
    this.tableEditing = false
    if (this.composing) this.finishComposition()
  }

  update(props: MarkdownEditorProps) {
    const annotationsChanged = this.props.annotations !== props.annotations
    const referenceChanged = this.referenceProp !== props.selectedTextContext
    this.props = props
    if (referenceChanged && this.composing) {
      this.setReference(props.selectedTextContext ?? null)
      this.referenceProp = props.selectedTextContext
    }
    if (this.composing) return
    const changed = editorSource(this.view.state) !== props.content
    if (changed) {
      const next = this.createState(props, this.changeGuard())
      const oldState = this.view.state
      const changes = externalDocumentChanges(oldState, next.doc)
      this.props.onTrackAnnotations?.(next.doc, changes, props.content)
      const context = mapReference(this.reference, oldState, next, changes)
      // Pixel offsets refer to the old measured height map. Rebuilding it can
      // change wrapping estimates dramatically, so restore CM's source anchor
      // and its viewport offset instead, mapped across the external edit.
      const snapshot = this.view.scrollSnapshot().map(changes)
      const mapped = oldState.selection.map(changes).main
      const selection = EditorSelection.single(mapped.anchor, mapped.head)
      this.view.setState(next.update({ selection, effects: setReference.of(context) }).state)
      if (oldState.field(references).context !== context) this.props.onSelectedTextChange?.(context)
      if (snapshot) this.view.dispatch({ effects: snapshot })
    }
    if (annotationsChanged || (changed && props.annotations?.length)) this.view.dispatch({ effects: setAnnotations.of(props.annotations ?? []) })
    const optionsKey = JSON.stringify([props.readOnly, props.editorLabel, props.preferences])
    if (!changed && optionsKey !== this.optionsKey) this.view.dispatch({ effects: this.configuration.reconfigure(this.options(props)) })
    this.optionsKey = optionsKey
    if (referenceChanged) this.setReference(props.selectedTextContext ?? null)
    this.referenceProp = props.selectedTextContext
  }

  setReference(context: SelectedTextContext | null) {
    if (context && !validSourceSelection(editorSource(this.view.state), context)) { context = null; this.props.onSelectedTextChange?.(null) }
    this.view.dispatch({ effects: setReference.of(context) })
  }

  selectSourceLines(): SelectedTextContext | null {
    const sourcePath = this.props.filePath
    if (!sourcePath) return null
    const { doc, selection } = this.view.state
    const range = selection.main
    const first = doc.lineAt(range.from).number
    const last = Math.max(first, doc.lineAt(range.to > range.from ? range.to - 1 : range.to).number)
    const source = editorSource(this.view.state)
    const result = sourceLineRange(source, first, last)
    if (!result?.text.trim()) return null
    return { ...result, sourcePath, sequence: (this.reference?.sequence ?? 0) + 1 }
  }

  run(command: EditorCommand) {
    this.view.focus()
    if (command.action === 'jump') {
      closeSearchPanel(this.view)

      if (command.annotationId) {
        const item = this.props.annotations?.find(note => note.id === command.annotationId)
        if (!item || item.detached || this.view.state.doc.sliceString(item.from, item.from + item.quote.length) !== item.quote) return
        this.view.dispatch({ selection: { anchor: item.from }, effects: EditorView.scrollIntoView(item.from, { y: 'center' }) })
        return
      }
      const line = this.view.state.doc.line(Math.max(1, Math.min(this.view.state.doc.lines, command.line ?? 1)))
      this.view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) })
    } else {
      openEditorSearch(this.view, command.action === 'replace')
    }
  }

  savePosition(): EditorViewState {
    const { doc, selection } = this.view.state
    // Persist the caret, not a transient selection that could replace the whole
    // manuscript on the first keystroke after reopening.
    const head = doc.lineAt(selection.main.head)
    const column = selection.main.head - head.from
    return { format: 'body-lines-v1', headLine: head.number, headColumn: column, scrollTop: this.view.scrollDOM.scrollTop }
  }

  restorePosition(value: unknown) {
    if (!value || typeof value !== 'object') return
    const position = value as EditorViewState
    if (position.format !== 'body-lines-v1' || !Number.isSafeInteger(position.headLine) || !Number.isSafeInteger(position.headColumn) || !Number.isFinite(position.scrollTop)) return

    const line = (number: number, column: number) => { const sourceLine = this.view.state.doc.line(Math.max(1, Math.min(number, this.view.state.doc.lines))); return Math.min(sourceLine.to, sourceLine.from + Math.max(0, column)) }
    // Collapse saved ranges too, including selections already stored on disk.
    this.view.dispatch({ selection: EditorSelection.single(line(position.headLine, position.headColumn)) })
    this.view.requestMeasure({ read: () => Math.max(0, position.scrollTop), write: top => { this.view.scrollDOM.scrollTop = top } })
  }

  destroy() {
    const focused = document.activeElement
    if (focused instanceof HTMLElement && this.view.dom.contains(focused)) focused.blur()
    if (this.tableEditing) {
      this.tableEditing = false
      this.finishComposition()
    }
    this.destroyed = true
    document.removeEventListener('mouseup', this.mouseUp)
    this.view.dom.removeEventListener('click', this.linkClick, true)
    this.view.dom.removeEventListener('focusin', this.tableFocus)
    this.view.dom.removeEventListener('blur', this.tableBlur, true)
    if (this.composing) this.props.onComposingChange?.(false)
    this.view.destroy()
  }
}
