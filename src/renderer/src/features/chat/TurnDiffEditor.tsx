import './monaco-setup'
import * as monaco from 'monaco-editor/editor/editor.api'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import { diff } from '@codemirror/merge'
import { ArrowRight, ChevronDown, ChevronUp, LocateFixed, Minus } from 'lucide-react'
import { editorSource, sourceLineEndings } from '../../components/markdown-editor/source-text'
import { Button, IconButton } from '../../components/ui/controls'
import { applyMonacoTheme } from '../../themes/monacoTheme'
import type { ComparisonDraft } from '../../workbench/comparison'

type DiffEditor = monaco.editor.IStandaloneDiffEditor
const logical = (text: string) => text.replace(/\r\n?/g, '\n')

// The draft's undo stack belongs to the selected file, independent of the versions on screen.
export function useDraftModel() {
  const model = useRef<monaco.editor.ITextModel | null>(null)
  useEffect(() => () => {
    model.current?.dispose()
    model.current = null
  }, [])
  return model
}

// Monaco offsets use LF. Let the manuscript's source field preserve original line endings.
function connectDraft(editor: DiffEditor, current: () => ComparisonDraft | undefined) {
  const pane = editor.getModifiedEditor()
  const model = pane.getModel()!
  let composing = false
  let restoring = false
  let source = current()!.content
  let detached: EditorState | undefined
  const start = pane.onDidCompositionStart(() => { composing = true; current()?.setComposing(true) })
  const end = pane.onDidCompositionEnd(() => { composing = false; current()?.setComposing(false) })
  const input = model.onDidChangeContent(event => {
    const draft = current()
    if (!draft || event.isFlush || event.isEolChange) return
    const view = draft.view?.current
    if (draft.busy || draft.conflict || (view && (view.composing || view.state.readOnly || editorSource(view.state) !== source))) {
      model.setValue(logical(draft.content))
      return
    }
    const changes = event.changes.map(edit => ({
      from: edit.rangeOffset, to: edit.rangeOffset + edit.rangeLength, insert: edit.text,
    })).reverse()
    const state = view?.state ?? detached ?? EditorState.create({ doc: source, extensions: sourceLineEndings(source) })
    const transaction = state.update({ changes, annotations: restoring ? isolateHistory.of('full') : undefined })
    source = editorSource(transaction.state)
    if (view) view.dispatch(transaction)
    else {
      detached = transaction.state
      draft.change(source)
    }
  })
  return {
    sync(text: string) {
      if (text === source) return
      source = text
      detached = undefined
      model.setValue(logical(text))
      model.setEOL(monaco.editor.EndOfLineSequence.LF)
    },
    replace(range: monaco.Range, text: string) {
      if (composing || current()?.content !== source) return
      restoring = true
      try {
        pane.pushUndoStop()
        pane.executeEdits('restore', [{ range, text }])
        pane.pushUndoStop()
      } finally { restoring = false }
    },
    dispose() {
      if (composing) current()?.setComposing(false)
      start.dispose(); end.dispose(); input.dispose()
    },
  }
}

function rangeAt(model: monaco.editor.ITextModel, from: number, to: number) {
  return monaco.Range.fromPositions(model.getPositionAt(from), model.getPositionAt(to))
}

export function TurnDiffEditor({ before, after, draft, draftModel, themeId }: {
  before: string; after: string; draft?: ComparisonDraft; draftModel: ReturnType<typeof useDraftModel>; themeId: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<DiffEditor | null>(null)
  const connection = useRef<ReturnType<typeof connectDraft> | null>(null)
  const latest = useRef(draft)
  const readOnly = !draft || draft.busy || draft.conflict
  const originalText = useMemo(() => logical(before), [before])
  const modifiedText = useMemo(() => logical(after), [after])
  const changes = useMemo(() => diff(originalText, modifiedText, { timeout: 40, scanLimit: 1500 }), [originalText, modifiedText])
  const [selected, setSelected] = useState({ index: 0, part: changes[0], text: modifiedText })
  const index = Math.min(selected.index, changes.length - 1)
  const change = changes[index]
  const matches = change && selected.part && change.fromA === selected.part.fromA && change.toA === selected.part.toA &&
    change.fromB === selected.part.fromB && modifiedText.slice(change.fromB, change.toB) === selected.text.slice(selected.part.fromB, selected.part.toB)
  const [reveal, setReveal] = useState(0)
  const select = (target: number) => {
    setSelected({ index: target, part: changes[target], text: modifiedText })
    setReveal(value => value + 1)
  }

  useLayoutEffect(() => { applyMonacoTheme(themeId) }, [themeId])
  // FileComparison keys the editor by version pair. Keep the models alive across keystrokes.
  useLayoutEffect(() => {
    const element = host.current!
    const original = monaco.editor.createModel(originalText, 'markdown')
    const modified = (draft && draftModel.current) || monaco.editor.createModel(modifiedText, 'markdown')
    if (draft) {
      draftModel.current = modified
      if (modified.getValue() !== modifiedText) modified.setValue(modifiedText)
    }
    modified.setEOL(monaco.editor.EndOfLineSequence.LF)
    const editor = monaco.editor.createDiffEditor(element, {
      readOnly, originalEditable: false, automaticLayout: true,
      renderSideBySide: true, useInlineViewWhenSpaceIsLimited: false,
      renderMarginRevertIcon: false, renderGutterMenu: false,
      hideUnchangedRegions: { enabled: true }, minimap: { enabled: false },
      scrollBeyondLastLine: false, wordWrap: 'on', diffWordWrap: 'on', ignoreTrimWhitespace: false,
      unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
    })
    element.setAttribute('aria-busy', 'true')
    const updated = editor.onDidUpdateDiff(() => element.setAttribute('aria-busy', 'false'))
    // Own the view model so a version switch cancels pending diff work before releasing either text.
    const viewModel = editor.createViewModel({ original, modified })
    editor.setModel(viewModel)
    instance.current = editor
    if (draft) connection.current = connectDraft(editor, () => latest.current)
    return () => {
      connection.current?.dispose()
      connection.current = null
      instance.current = null
      updated.dispose()
      editor.setModel(null)
      viewModel.dispose()
      editor.dispose()
      original.dispose()
      if (!draft) modified.dispose()
    }
  }, [])

  useLayoutEffect(() => {
    latest.current = draft
    if (draft) connection.current?.sync(draft.content)
  }, [draft])
  useLayoutEffect(() => {
    const model = instance.current!.getModel()!.original
    if (model.getValue() !== originalText) model.setValue(originalText)
  }, [originalText])
  useLayoutEffect(() => { instance.current?.updateOptions({ readOnly }) }, [readOnly])
  useLayoutEffect(() => {
    const editor = instance.current!
    const panes = [editor.getOriginalEditor(), editor.getModifiedEditor()]
    const listeners = panes.map((pane, side) => pane.onMouseDown(event => {
      if (!event.target.position) return
      const offset = pane.getModel()!.getOffsetAt(event.target.position)
      const target = changes.findIndex(part => side
        ? offset >= part.fromB && offset <= part.toB
        : offset >= part.fromA && offset <= part.toA)
      if (target >= 0) setSelected({ index: target, part: changes[target], text: modifiedText })
    }))
    const highlights = panes.map((pane, side) => {
      if (!matches) return
      const range = side ? rangeAt(pane.getModel()!, change.fromB, change.toB) : rangeAt(pane.getModel()!, change.fromA, change.toA)
      return pane.createDecorationsCollection([{ range, options: { inlineClassName: 'turn-diff-focus', beforeContentClassName: range.isEmpty() ? 'turn-diff-point' : undefined } }])
    })
    return () => { listeners.forEach(item => item.dispose()); highlights.forEach(item => item?.clear()) }
  }, [changes, modifiedText, change, matches])
  useLayoutEffect(() => {
    const editor = instance.current!
    if (!change) return
    const pane = editor.getModifiedEditor()
    pane.revealPositionInCenter(pane.getModel()!.getPositionAt(change.fromB))
  }, [reveal])
  const restoreNext = useRef(false)
  useLayoutEffect(() => {
    if (!restoreNext.current) return
    restoreNext.current = false
    if (change) select(index)
  }, [modifiedText])
  const restore = () => {
    const model = instance.current?.getModel()?.modified
    if (!model || readOnly || !matches || model.getValue() !== modifiedText) return
    restoreNext.current = true
    connection.current?.replace(rangeAt(model, change.fromB, change.toB), originalText.slice(change.fromA, change.toA))
  }

  return <>
    <div className="turn-diff-navigation" role="group" aria-label="差异导航">
      {!change ? <span>正文相同</span> : <>
        {changes.length > 1 ? <>
          <IconButton label="上一处差异" onClick={() => select((index + changes.length - 1) % changes.length)}><ChevronUp size={16} /></IconButton>
          <span role="status">差异 {index + 1} / {changes.length}</span>
          <IconButton label="下一处差异" onClick={() => select((index + 1) % changes.length)}><ChevronDown size={16} /></IconButton>
        </> : <Button aria-label="定位唯一一处差异" onClick={() => select(0)}><LocateFixed size={15} />1 处差异</Button>}
        {draft && (matches
          ? <Button className="comparison-restore" variant="secondary" disabled={readOnly} onClick={restore}>
            {change.fromA === change.toA ? <><Minus size={15} />删除此处新增文字</>
              : <><ArrowRight size={15} />{change.fromB === change.toB ? '从左稿补回此处' : '用左稿替换此处'}</>}
          </Button>
          : <Button onClick={() => select(index)}>定位此处</Button>)}
      </>}
    </div>
    <div className="turn-diff-content" ref={host} onKeyDown={event => {
      if (draft && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void draft.flush()
      }
    }} />
  </>
}
