import type { ComparisonTurns } from '../../workbench/comparison'
import { FileComparison, useVersionHistory, type VersionPair } from './FileComparison'
import { useModalFocus } from '../../components/ui/Dialog'
import { Button } from '../../components/ui/controls'
import { useRef, useState } from 'react'
import ConfirmDialog from '../../components/ConfirmDialog'
import { persistProjectEditorDrafts } from '../../hooks/useRecoverableSave'
import './turn-diff.css'
import { X } from 'lucide-react'
import ViewportPortal from '../../components/ViewportPortal'
import { DEFAULT_APP_THEME_ID } from '../../../../shared/app-themes'
import { formatDiagnosticMessage } from '../../../../shared/diagnostic-text'
import type { TurnChangeSummary } from '../../../../shared/turn-changes'

const labels = { created: '新建', modified: '修改', deleted: '删除' }

export function TurnDiffViewer({ turns, rootPath, summary, themeId = DEFAULT_APP_THEME_ID, onSummaryChange, onClose }: {
  turns?: ComparisonTurns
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

  const [branch] = useState(turns)
  const versions = useVersionHistory(rootPath, branch)
  const [pair, setPair] = useState<VersionPair>()
  const selectFile = (path: string) => {
    if (path === selected.path) return
    setSelectedPath(path)
    setPair(undefined)
    setRevertError('')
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
        <Button variant="secondary" disabled={reverting || !!pair || summary.files.every(file => file.reverted)} onClick={() => setConfirmation(null)}>全部撤回</Button>
        <Button className="turn-diff-close" disabled={reverting} onClick={close}><X size={16} /><span>关闭</span></Button>
      </div>
    </header>
    {revertError && <p className="turn-diff-error" role="alert">{revertError}</p>}
    <div className="turn-diff-body">
      <nav aria-label="改动文件" className="turn-diff-files">
        {summary.files.map(file => <Button key={file.path} aria-current={file.path === selected.path ? 'true' : undefined} className="turn-diff-file" disabled={reverting} onClick={() => selectFile(file.path)}>
          <span className="turn-diff-file-path">{file.displayPath}</span>
          <span className={'turn-diff-kind turn-diff-kind-' + (file.reverted ? 'reverted' : file.kind)}>{file.reverted ? '已撤回' : labels[file.kind]}</span>
        </Button>)}
      </nav>
      <main className="turn-diff-main">
        <FileComparison key={selected.path} root={rootPath} id={summary.id} versions={versions} file={selected}
          themeId={themeId} busy={reverting} onBusy={setReverting} pair={pair} onPair={setPair}
          onRevert={() => setConfirmation(selected.path)} />
      </main>
    </div>
    <ConfirmDialog visible={confirmation !== undefined} title={all ? '撤回本轮全部改动？' : '撤回资源改动？'}
      message={all ? '将恢复本轮尚未撤回的改动。' : `将恢复「${target?.displayPath}」在本轮修改前的状态。${target?.path !== target?.displayPath ? '涉及目录成员变更时会同时恢复相关资源。' : ''}`}
      confirmLabel={all ? '全部撤回' : '撤回改动'} onConfirm={() => void revert()} onCancel={() => setConfirmation(undefined)} />
  </div></ViewportPortal>
}
