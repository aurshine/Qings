import { Button, SaveStatus } from '../../components/ui/controls'
import { showError } from '../../utils/toastManager'
import type { useManuscript } from './useManuscript'

type Props = { doc: ReturnType<typeof useManuscript> }

export function runDocumentTask(task: () => Promise<unknown>) {
  void task().catch(error => showError('文稿操作失败', error))
}

export function DocumentConflictActions({ doc }: Props) {
  return doc.conflict && <div className="writing-conflict flex flex-wrap gap-2">
    <Button className="writing-button" onClick={() => runDocumentTask(() => doc.resolveConflict(false))}>使用我的内容（覆盖磁盘内容）</Button>
    <Button className="writing-button" onClick={() => runDocumentTask(() => doc.resolveConflict(true))}>使用磁盘内容（放弃我的修改）</Button>
    <Button className="writing-button" onClick={() => runDocumentTask(doc.saveAs)}>另存为…</Button>
  </div>
}

export function DocumentSaveStatus({ doc }: Props) {
  return <Button className="writing-save-status" aria-label="保存文稿（Ctrl+S）" onClick={() => runDocumentTask(doc.flush)}>
    <SaveStatus error={doc.saveState === 'conflict' || doc.saveState === 'error'} saving={doc.saveState === 'saving'} dirty={doc.saveState === 'dirty'}>{doc.status}</SaveStatus>
  </Button>
}
