import { showError } from '../../utils/toastManager'
import { useModalFocus } from '../../components/ui/Dialog'
import { Button } from '../../components/ui/controls'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './monaco-setup'
import './turn-diff.css'
import { X } from 'lucide-react'
import * as monaco from 'monaco-editor/editor/editor.api'
import ViewportPortal from '../../components/ViewportPortal'
import { applyMonacoTheme } from '../../themes/monacoTheme'
import { DEFAULT_APP_THEME_ID } from '../../../../shared/app-themes'
import type { TurnChangeSummary, TurnFileChange } from '../../../../shared/turn-changes'

function SnapshotDiff({ content, themeId }: { content: TurnFileChange; themeId: string }) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!host.current) return
    const original = monaco.editor.createModel(content.before ?? '', 'markdown')
    const modified = monaco.editor.createModel(content.after ?? '', 'markdown')
    const editor = monaco.editor.createDiffEditor(host.current, {
      readOnly: true, originalEditable: false, automaticLayout: true,
      renderSideBySide: true, useInlineViewWhenSpaceIsLimited: false,
      hideUnchangedRegions: { enabled: true }, minimap: { enabled: false },
      scrollBeyondLastLine: false, wordWrap: 'on', diffWordWrap: 'on', ignoreTrimWhitespace: false,
      unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
    })
    const element = host.current
    element.setAttribute('aria-busy', 'true')
    const updated = editor.onDidUpdateDiff(() => element.setAttribute('aria-busy', 'false'))
    editor.setModel({ original, modified })
    return () => {
      updated.dispose()
      editor.setModel(null)
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [content])
  useLayoutEffect(() => { applyMonacoTheme(themeId) }, [themeId])
  return <div ref={host} className="h-full w-full" />
}
function FileComparison({ rootPath, id, path, themeId }: { rootPath: string; id: string; path: string; themeId: string }) {
  const [content, setContent] = useState<TurnFileChange | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let disposed = false
    window.electronAPI.readTurnChangeFile(id, path, rootPath).then(result => {
      if (!disposed) setContent(result)
    }).catch(reason => {
      if (!disposed) { setFailed(true); showError('读取快照失败', reason) }
    })
    return () => { disposed = true }
  }, [rootPath, id, path])
  if (failed) return null
  if (!content) return <p className="turn-diff-placeholder" role="status">正在读取快照…</p>
  return <SnapshotDiff content={content} themeId={themeId} />
}

const labels = { created: '新建', modified: '修改', deleted: '删除' }

export function TurnDiffViewer({ rootPath, summary, themeId = DEFAULT_APP_THEME_ID, onClose }: { rootPath: string; summary: TurnChangeSummary; themeId?: string; onClose: () => void }) {
  const [selectedPath, setSelectedPath] = useState(summary.files[0].path)
  const selected = summary.files.find(file => file.path === selectedPath) ?? summary.files[0]
  const surface = useRef<HTMLDivElement>(null)
  useModalFocus(surface, true, onClose)

  return <ViewportPortal><div ref={surface} tabIndex={-1} role="dialog" aria-modal="true" aria-label="本轮文件改动" className="turn-diff-shell">
    <header className="turn-diff-header">
      <h2>本轮文件改动</h2>
      <Button className="turn-diff-close" onClick={onClose}><X size={16} /><span>关闭</span></Button>
    </header>
    <div className="turn-diff-body">
      <nav aria-label="改动文件" className="turn-diff-files">
        {summary.files.map(file => <Button key={file.path} aria-current={file.path === selected.path ? 'true' : undefined} className="turn-diff-file" onClick={() => setSelectedPath(file.path)}>
          <span className="turn-diff-file-path">{file.displayPath}</span>
          <span className={'turn-diff-kind turn-diff-kind-' + file.kind}>{labels[file.kind]}</span>
        </Button>)}
      </nav>
      <main className="turn-diff-main">
        <div className="turn-diff-path">{selected.displayPath}</div>
        <div className="turn-diff-sides"><span>修改前</span><span>修改后</span></div>
        <div className="turn-diff-content">
          <FileComparison key={selected.path} rootPath={rootPath} id={summary.id} path={selected.path} themeId={themeId} />
        </div>
      </main>
    </div>
  </div></ViewportPortal>
}
