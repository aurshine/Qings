import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { diff } from '@codemirror/merge'
import type { WritingPreferences } from '../../../../shared/manuscript'
import { editorSource } from '../../components/markdown-editor/source-text'
import { writingLayoutStyle } from '../../components/writing-layout'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { Button } from '../../components/ui/controls'
import type { Comparison } from '../../workbench/comparison'
import './manuscript-comparison.css'

type Version = { value: string; label: string; id: string; side: 'before' | 'after' }
type ViewRef = RefObject<EditorView | null>
const setMarks = StateEffect.define<DecorationSet>()
const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setMarks)) return effect.value
    return transaction.docChanged ? Decoration.none : value
  },
  provide: field => EditorView.decorations.from(field),
})
const logical = (text: string) => text.replace(/\r\n?/g, '\n')

function useVersions(root: string, request: Comparison) {
  const [versions, setVersions] = useState<Version[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    async function load() {
      const choices: Version[] = []
      for (const turn of request.turns) {
        const summary = await window.electronAPI.getTurnChangeSummary(turn.id, root)
        if (cancelled) return
        const file = summary?.files.find(item => item.path === request.snapshotPath)
        if (!file) continue
        if (file.kind === 'created') choices.length = 0
        if (file.kind !== 'created') choices.push({ id: turn.id, side: 'before', value: turn.id + '-before', label: '修改前 · ' + turn.label })
        if (file.kind !== 'deleted') choices.push({ id: turn.id, side: 'after', value: turn.id + '-after', label: '修改后 · ' + turn.label })
      }
      if (!choices.some(choice => choice.id === request.requestId)) throw new Error('原记录已清理或该路径已重新创建')
      setVersions(choices)
    }
    void load().catch(reason => { if (!cancelled) setError(String(reason)) })
    return () => { cancelled = true }
  }, [root, request])
  return { versions, error }
}

function useSnapshot(root: string, path: string, version?: Version) {
  const [snapshot, setSnapshot] = useState<{ version: Version; text?: string; error?: string }>()
  useEffect(() => {
    if (!version) return
    let cancelled = false
    window.electronAPI.readTurnChangeFile(version.id, path, root, 'content').then(file => {
      const text = file[version.side]
      if (text === null) throw new Error('该版本没有正文')
      if (!cancelled) setSnapshot({ version, text: logical(text) })
    }).catch(reason => { if (!cancelled) setSnapshot({ version, error: String(reason) }) })
    return () => { cancelled = true }
  }, [root, path, version])
  return snapshot?.version === version ? snapshot : undefined
}

function HistoryPane({ text, view, preferences, label }: {
  text: string; view: ViewRef; preferences: WritingPreferences; label: string
}) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const instance = new EditorView({ parent: host.current!, doc: text, extensions: [
      EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': label, tabindex: '0' }),
    ] })
    view.current = instance
    return () => { view.current = null; instance.destroy() }
  }, [text, view, label])
  return <div className="writing-page history-pane">
    <div className="markdown-editor" style={writingLayoutStyle(text, preferences)}>
      <div className="markdown-editor-host" ref={host} />
    </div>
  </div>
}

interface Props {
  request: Comparison
  root: string
  current: ViewRef
  content: string
  preferences: WritingPreferences
  blocked: boolean
  onClose: () => void
}

export function ManuscriptComparison({ request, root, current, content, preferences, blocked, onClose }: Props) {
  const { versions, error } = useVersions(root, request)
  const [leftKey, setLeft] = useState('')
  const [rightKey, setRight] = useState('current')
  const left = versions.find(item => leftKey ? item.value === leftKey : item.id === request.requestId)
  const right = versions.find(item => item.value === rightKey)
  const original = useSnapshot(root, request.snapshotPath, left)
  const historical = useSnapshot(root, request.snapshotPath, right)
  const before = original?.text
  const after = right ? historical?.text : logical(content)
  const changes = useMemo(() => before === undefined || after === undefined ? [] :
    diff(before, after, { timeout: 40, scanLimit: 1500 }), [before, after])
  const [selected, setSelected] = useState<{ index: number; part: typeof changes[number]; text: string }>()
  const index = Math.min(selected?.index ?? 0, changes.length - 1)
  const change = changes[index]
  // An edit can reorder ranges or replace the text under the active highlight.
  const matchesSelection = change && selected && change.fromA === selected.part.fromA && change.toA === selected.part.toA
    && change.fromB === selected.part.fromB && after?.slice(change.fromB, change.toB) === selected.text
  const a = useRef<EditorView | null>(null)
  const historyView = useRef<EditorView | null>(null)
  const b = right ? historyView : current
  const failure = error || original?.error || historical?.error
  const ready = before !== undefined && after !== undefined

  useEffect(() => {
    const views = [a.current, b.current]
    if (!ready) return
    views.forEach((view, side) => {
      if (!view || view.state.doc.toString() !== (side ? after : before)) return
      const ranges = changes.map((part, i) => {
        const from = side ? part.fromB : part.fromA
        const to = side ? part.toB : part.toA
        const name = (side ? 'draft-change' : 'old-change') + (i === index ? ' focused-change' : '')
        return from === to
          ? Decoration.line({ class: name + ' empty-change' }).range(view.state.doc.lineAt(from).from)
          : Decoration.mark({ class: name, attributes: { 'data-change': String(i) } }).range(from, to)
      })
      const decorations = Decoration.set(ranges, true)
      view.dispatch({ effects: view.state.field(marks, false)
        ? setMarks.of(decorations)
        : StateEffect.appendConfig.of(marks.init(() => decorations)) })
    })
  }, [before, after, changes, index, b, ready, content])

  useEffect(() => {
    const view = current.current
    return () => {
      if (view?.dom.isConnected && view.state.field(marks, false)) view.dispatch({ effects: setMarks.of(Decoration.none) })
    }
  }, [current, ready, right])

  const selectChange = (target: number) => {
    const part = changes[target]
    if (part && after !== undefined) setSelected({ index: target, part, text: after.slice(part.fromB, part.toB) })
  }
  const reveal = (target: number) => {
    const part = changes[target]
    if (!part) return
    selectChange(target)
    a.current?.dispatch({ effects: EditorView.scrollIntoView(part.fromA, { y: 'center' }) })
    b.current?.dispatch({ effects: EditorView.scrollIntoView(part.fromB, { y: 'center' }) })
  }
  useEffect(() => {
    if (ready) reveal(0)
  }, [ready, leftKey, rightKey])

  useEffect(() => {
    const panes = [a.current, b.current]
    const select = (event: MouseEvent) => {
      const mark = (event.target as HTMLElement).closest<HTMLElement>('[data-change]')
      if (mark) selectChange(Number(mark.dataset.change))
    }
    for (const pane of panes) pane?.dom.addEventListener('click', select)
    return () => {
      for (const pane of panes) pane?.dom.removeEventListener('click', select)
    }
  }, [ready, b, left, right, changes])

  const [restored, setRestored] = useState(false)
  useEffect(() => {
    if (!restored) return
    if (index >= 0) reveal(index)
    setRestored(false)
  }, [restored])
  const restore = () => {
    const view = current.current
    if (!view || right || blocked || view.composing || view.state.readOnly || !change || before === undefined) return
    if (!matchesSelection || editorSource(view.state) !== content) return
    const insert = before.slice(change.fromA, change.toA)
    view.dispatch({
      changes: { from: change.fromB, to: change.toB, insert },
      selection: { anchor: change.fromB + insert.length },
      annotations: isolateHistory.of('full'), scrollIntoView: true,
    })
    setRestored(true)
    view.focus()
  }
  return <>
    <div className="comparison-tools" data-history={!!right}>
      {versions.length > 0 && <>
        <DropdownSelect compact label="对照版本" options={versions} value={left?.value ?? ''} onChange={setLeft} />
        <DropdownSelect compact label="目标版本" options={[{ value: 'current', label: '当前稿' }, ...versions]} value={rightKey} onChange={setRight} />
      </>}
      {failure ? <span role="alert">{failure}</span> : !ready ? <span role="status">正在读取历史稿…</span> :
        changes.length ? <>
          <Button onClick={() => reveal((index + changes.length - 1) % changes.length)}>上一处</Button>
          <span>{index + 1} / {changes.length}</span>
          <Button onClick={() => reveal((index + 1) % changes.length)}>下一处</Button>
          {!right && (matchesSelection
            ? <Button variant="secondary" disabled={blocked} onClick={restore}>恢复此处</Button>
            : <Button onClick={() => reveal(index)}>定位此处</Button>)}
        </> : <span>正文相同</span>}
      <Button onClick={onClose}>退出对照</Button>
    </div>
    {before !== undefined && <HistoryPane text={before} view={a} preferences={preferences} label="历史原稿" />}
    {right && after !== undefined && <HistoryPane text={after} view={historyView} preferences={preferences} label="历史目标稿" />}
  </>
}
