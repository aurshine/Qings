import { ProjectLinkContext, editorLink } from '../ProjectLink'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CodeMirrorAdapter } from './CodeMirrorAdapter'
import type { MarkdownEditorProps } from './editor-contract'
import { Button } from '../ui/controls'
import { MenuSurface } from '../ui/Menu'
import ViewportPortal from '../ViewportPortal'
import { loadProjectUIState, queueProjectEditorViewState } from '../../hooks/project-ui-state'
import { registerEditorInput } from '../../hooks/editor-input'
import { writingLayoutStyle } from '../writing-layout'
import './editor-theme.css'

export function MarkdownEditor(props: MarkdownEditorProps) {
  const openLink = useContext(ProjectLinkContext)
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<CodeMirrorAdapter | null>(null)
  const latest = useRef(props); latest.current = props
  const updatePositionPath = useRef<(path: string | null) => void>(() => {})
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const { rootPath, filePath } = props
  const identity = JSON.stringify([rootPath, props.sessionId ?? filePath])

  useLayoutEffect(() => {
    let active = true
    let loaded = false
    let positionPath = filePath
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      if (loaded && rootPath && positionPath) queueProjectEditorViewState(rootPath, positionPath, { state: instance.savePosition(), updatedAt: Date.now() })
    }
    const instance = new CodeMirrorAdapter(host.current!, latest.current, () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(save, 200)
    })
    editor.current = instance
    const viewRef = latest.current.viewRef
    if (viewRef) viewRef.current = instance.view
    updatePositionPath.current = path => {
      if (path === positionPath) return
      positionPath = path
      save()
    }
    const unregister = registerEditorInput(() => instance.settleInput())
    if (rootPath && filePath) void loadProjectUIState(rootPath).then(state => {
      if (!active) return
      loaded = true
      if (positionPath !== filePath) save()
      else if (latest.current.command?.action !== 'jump') instance.restorePosition(state.editorViewStates?.[filePath]?.state)
    }).catch(error => { loaded = true; console.warn('读取文档位置失败', error) })
    return () => {
      active = false
      unregister()
      if (timer) clearTimeout(timer)
      save()
      if (viewRef) viewRef.current = null
      instance.destroy()
      editor.current = null
    }
  }, [identity])

  useLayoutEffect(() => { updatePositionPath.current(filePath) }, [identity, filePath])
  useLayoutEffect(() => { editor.current?.update(props) })
  useEffect(() => { if (props.command) editor.current?.run(props.command) }, [props.command, identity])

  return <div className={`markdown-editor${props.bgImage ? ' has-bg' : ''}`} data-editor-identity={identity} style={writingLayoutStyle(props.preferences)} onMouseDownCapture={event => {
    // Keep CodeMirror from replacing the widget with source before click.
    if (event.button === 0 && !event.altKey && editorLink(event.target, filePath)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }} onClickCapture={event => {
    const target = !event.altKey && editorLink(event.target, filePath)
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    openLink(target.path, target.line)
  }} onClick={event => {
    const id = (event.target as Element).closest<HTMLElement>('[data-annotation]')?.dataset.annotation
    if (id && editor.current?.view.state.selection.main.empty) props.onShowAnnotation?.(id)
  }} onContextMenu={event => {
    if (!(event.target as HTMLElement).closest('.cm-content, .cm-gutters')) return
    event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY })
  }}>
    <div className="markdown-editor-host" ref={host} />
    {menu && <ViewportPortal><MenuSurface label="文档操作" onClose={() => setMenu(null)} className="fixed z-[100] w-60" style={{ left: Math.max(0, Math.min(menu.x, window.innerWidth - 240)), top: Math.max(0, Math.min(menu.y, window.innerHeight - 240)) }}>
      <Button onClick={() => { editor.current?.view.focus(); document.execCommand('copy'); setMenu(null) }}>复制</Button>
      {!props.readOnly && <><Button onClick={() => { editor.current?.view.focus(); document.execCommand('cut'); setMenu(null) }}>剪切</Button><Button onClick={() => { editor.current?.view.focus(); document.execCommand('paste'); setMenu(null) }}>粘贴</Button></>}
      <Button onClick={() => { editor.current?.run({ action: 'find', request: Date.now() }); setMenu(null) }}>查找与替换</Button>
      {props.onAddAnnotation && <Button disabled={editor.current?.view.state.selection.main.empty} onClick={() => { setMenu(null); props.onAddAnnotation?.() }}>添加批注</Button>}
    </MenuSurface></ViewportPortal>}
  </div>
}
