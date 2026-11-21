import { Button, SaveStatus } from '../../components/ui/controls'
import type { CreativeMemoryController } from './useCreativeMemory'
import { AlertCircle, Brain } from 'lucide-react'
import PromptDialog from '../../components/PromptDialog'
import ConfirmDialog from '../../components/ConfirmDialog'
import { MarkdownEditor } from '../../components/markdown-editor/MarkdownEditor'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import './creative-rules-workspace.css'

interface CreativeRulesWorkspaceProps {
  rootPath: string | null
  memory: CreativeMemoryController
  bgImage?: string | null
}

export function CreativeRulesWorkspace({ rootPath, memory, bgImage = null }: CreativeRulesWorkspaceProps) {
  const { preferences } = useWritingPreferences(rootPath)
  const { initial, document, content, dirty, saving, loading, error, loadError, remote, setRemote, selected, dialog, setDialog, saveLatest, retryLoad, inspectConflict, editStructure } = memory

  if (!rootPath) {
    return <div className="memory-workspace-empty"><Brain size={28} /><p>打开作品项目后即可查看长期记忆</p></div>
  }

  return (
    <section className="memory-workspace">
      <header className="memory-workspace-header">
        <div className="memory-workspace-heading">
          <span className="memory-workspace-heading-icon"><Brain size={21} strokeWidth={1.8} /></span>
          <div>
            <h1>作品长期记忆</h1>
            <span className="memory-workspace-eyebrow">索引每次会话加载，资料按需读取</span>
          </div>
        </div>
      </header>

      <div className="memory-workspace-body">
        <div className="memory-document-shell">
          {initial?.diagnostics?.map(message => <div key={message} role="status" className="memory-error">{message}</div>)}
          {error && <div role="alert" className="memory-error"><AlertCircle size={16} /><span>{error}{!loadError && '。本地修改保留为恢复草稿。'}</span>{loadError ? <Button onClick={retryLoad}>重新读取</Button> : <><Button onClick={() => void saveLatest()}>重试保存</Button><Button onClick={() => void inspectConflict()}>查看磁盘版本</Button></>}</div>}
          {remote?.projectRef === rootPath && document && <details open><summary>磁盘版本（可对照编辑区合并）</summary><pre className="whitespace-pre-wrap">{remote.content}</pre><Button onClick={() => { document.rebase({ value: remote.content, version: remote.digest }); setRemote(null) }}>保留本地文本并合并</Button><Button onClick={() => { document.rebase({ value: remote.content, version: remote.digest }, true); setRemote(null) }}>使用磁盘版本</Button></details>}
          <div className="memory-editor-content">
            {!selected.path ? <div className="memory-loading">选择或新建记忆资料</div> : loading ? <div className="memory-loading">正在读取记忆…</div> : !document?.loaded ? <div className="memory-unavailable">记忆未能加载，请处理错误后重试</div> : <MarkdownEditor key={selected.path} editRevision={document.editRevision} onComposingChange={composing => document.setComposing(composing)} content={content} onChange={value => document.change(value)} preferences={preferences} rootPath={rootPath} filePath={selected.path} bgImage={bgImage} editorLabel="长期记忆原文" onBlur={() => { if (dirty && !error) void saveLatest() }} /> }
          </div>
          <div className="memory-editor-status" aria-live="polite">
            <SaveStatus saving={saving} dirty={dirty} error={Boolean(error)} loading={loading} />
            <span>{content.length} 个字符</span>
          </div>
        </div>
      </div>
      <PromptDialog visible={dialog?.action === 'create' || dialog?.action === 'rename'} title={dialog?.action === 'rename' ? '重命名资料' : '新建记忆资料'} defaultValue={dialog?.action === 'rename' ? dialog.target.name.split('/').at(-1)!.replace(/\.md$/, '') : ''} placeholder="输入资料名称" maxLength={TITLE_MAX_LENGTH} fileExtension=".md" onCancel={() => setDialog(null)} onConfirm={value => void editStructure(value)} />
      <ConfirmDialog visible={dialog?.action === 'delete'} title="删除记忆资料" message={`确定删除“${dialog && dialog.action !== 'create' ? dialog.target.name.replace(/\.md$/, '') : ''}”？`} onCancel={() => setDialog(null)} onConfirm={() => void editStructure()} />
    </section>
  )
}
