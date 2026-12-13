import type { Comparison, OpenComparison } from '../../workbench/comparison'
import { workspaceAreas } from '../../../../shared/workspace-area'
import { showError } from '../../utils/toastManager'
import { useModalFocus } from '../../components/ui/Dialog'
import { Button } from '../../components/ui/controls'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog'
import { persistProjectEditorDrafts } from '../../hooks/useRecoverableSave'
import './monaco-setup'
import './turn-diff.css'
import { X } from 'lucide-react'
import * as monaco from 'monaco-editor/editor/editor.api'
import ViewportPortal from '../../components/ViewportPortal'
import { applyMonacoTheme } from '../../themes/monacoTheme'
import { DEFAULT_APP_THEME_ID } from '../../../../shared/app-themes'
import { formatDiagnosticMessage } from '../../../../shared/diagnostic-text'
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

export function TurnDiffViewer({ turns, onCompare, rootPath, summary, themeId = DEFAULT_APP_THEME_ID, onSummaryChange, onClose }: {
  turns?: Comparison['turns']; onCompare?: OpenComparison
  rootPath: string; summary: TurnChangeSummary; themeId?: string; onSummaryChange: (summary: TurnChangeSummary | null) => void; onClose: () => void
}) {
  const [selectedPath, setSelectedPath] = useState(summary.files[0].path)
  const selected = summary.files.find(file => file.path === selectedPath) ?? summary.files[0]
  const [confirmation, setConfirmation] = useState<string | null>()
  const [reverting, setReverting] = useState(false)
  const [revertError, setRevertError] = useState('')
  const all = confirmation === null
  const target = summary.files.find(file => file.path === confirmation)
  const surface = useRef<HTMLDivElement>(null)
  const close = () => { if (!reverting) onClose() }
  useModalFocus(surface, true, close)

  const canCompare = turns && onCompare && selected.kind !== 'deleted' && !(selected.kind === 'created' && selected.reverted)
    && workspaceAreas.some(area => selected.displayPath.startsWith('/' + area + '/'))
  const compare = async () => {
    if (!onCompare || !turns) return
    setReverting(true)
    try {
      if (await onCompare({ path: selected.displayPath, snapshotPath: selected.path, requestId: summary.id, turns })) onClose()
      else setRevertError('无法打开当前稿，请检查资源是否仍存在或有保存冲突。')
    } catch (error) { setRevertError(formatDiagnosticMessage(error, '打开对照失败')) }
    finally { setReverting(false) }
  }

  const revert = async () => {
    if (confirmation === undefined || reverting) return
    setReverting(true)
    setConfirmation(undefined)
    setRevertError('')
    const label = all ? '全部撤回失败' : '撤回改动失败'
    try {
      await persistProjectEditorDrafts(rootPath)
      const result = await window.electronAPI.revertTurnChanges(summary.id, rootPath, confirmation ?? undefined)
      if ('error' in result) setRevertError(formatDiagnosticMessage(result.error, label))
      else onSummaryChange(result.summary)
    } catch (error) { setRevertError(formatDiagnosticMessage(error, label)) }
    finally { setReverting(false) }
  }

  return <ViewportPortal><div ref={surface} tabIndex={-1} role="dialog" aria-modal="true" aria-label="本轮文件改动" className="turn-diff-shell">
    <header className="turn-diff-header">
      <h2>本轮文件改动</h2>
      <div className="turn-diff-actions">
        <Button variant="secondary" disabled={reverting || summary.files.every(file => file.reverted)} onClick={() => setConfirmation(null)}>全部撤回</Button>
        <Button className="turn-diff-close" disabled={reverting} onClick={close}><X size={16} /><span>关闭</span></Button>
      </div>
    </header>
    {revertError && <p className="turn-diff-error" role="alert">{revertError}</p>}
    <div className="turn-diff-body">
      <nav aria-label="改动文件" className="turn-diff-files">
        {summary.files.map(file => <Button key={file.path} aria-current={file.path === selected.path ? 'true' : undefined} className="turn-diff-file" onClick={() => setSelectedPath(file.path)}>
          <span className="turn-diff-file-path">{file.displayPath}</span>
          <span className={'turn-diff-kind turn-diff-kind-' + (file.reverted ? 'reverted' : file.kind)}>{file.reverted ? '已撤回' : labels[file.kind]}</span>
        </Button>)}
      </nav>
      <main className="turn-diff-main">
        <div className="turn-diff-resource">
          <div className="turn-diff-path">{selected.displayPath}</div>
          {canCompare && <Button variant="secondary" disabled={reverting} onClick={() => void compare()}>与当前稿对照</Button>}
          <Button variant="secondary" disabled={reverting || selected.reverted} onClick={() => setConfirmation(selected.path)}>撤回改动</Button>
        </div>
        <div className="turn-diff-sides"><span>修改前</span><span>修改后</span></div>
        <div className="turn-diff-content">
          <FileComparison key={selected.path} rootPath={rootPath} id={summary.id} path={selected.path} themeId={themeId} />
        </div>
      </main>
    </div>
    <ConfirmDialog visible={confirmation !== undefined} title={all ? '撤回本轮全部改动？' : '撤回资源改动？'}
      message={all ? '将恢复本轮尚未撤回的改动。' : `将恢复「${target?.displayPath}」在本轮修改前的状态。${target?.path !== target?.displayPath ? '涉及目录成员变更时会同时恢复相关资源。' : ''}`}
      confirmLabel={all ? '全部撤回' : '撤回改动'} onConfirm={() => void revert()} onCancel={() => setConfirmation(undefined)} />
  </div></ViewportPortal>
}
