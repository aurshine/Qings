import { Button, IconButton, SaveStatus } from '../../components/ui/controls'
import React, { useEffect, useRef, useState } from 'react'
import { FileText, PanelRightOpen } from 'lucide-react'
import { MarkdownEditor } from '../../components/markdown-editor/MarkdownEditor'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { useWorkspaceResources } from '../../hooks/workspace-resources'
import { useManuscript } from './useManuscript'
import type { SelectedTextContext } from '../../global'
import type { EditorCommand } from '../../components/markdown-editor/editor-contract'
import { showToast } from '../../utils/toastManager'

interface Props {
  manuscript: ReturnType<typeof useManuscript>
  rootPath: string | null
  bgImage: string | null
  selectedTextContext: SelectedTextContext | null
  onSelectedTextChange: (context: SelectedTextContext | null) => void
  jumpLine: { line: number; request: number } | null
  companionOpen: boolean
  onCompanionToggle: () => void
}

export function WritingWorkspace({ manuscript: doc, rootPath, bgImage, selectedTextContext, onSelectedTextChange, jumpLine, companionOpen, onCompanionToggle }: Props) {
  const companionToggle = useRef<HTMLButtonElement>(null)
  const wasCompanionOpen = useRef(companionOpen)
  const [command, setCommand] = useState<EditorCommand | null>(null)
  const [selectionCount, setSelectionCount] = useState(0)
  const { preferences, ready: preferencesReady } = useWritingPreferences(rootPath)
  const count = doc.count
  const { statistics } = useWorkspaceResources(rootPath)
  const liveDelta = doc.activeFilePath ? count - (statistics?.files[doc.activeFilePath] ?? 0) : 0
  const latest = useRef(doc)
  latest.current = doc
  const run = (task: () => Promise<unknown>) => void task().catch(error => showToast('error', String(error)))
  useEffect(() => { if (jumpLine) { setCommand({ action: 'jump', ...jumpLine }) } }, [jumpLine])
  useEffect(() => {
    if (wasCompanionOpen.current && !companionOpen) companionToggle.current?.focus()
    wasCompanionOpen.current = companionOpen
  }, [companionOpen])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest?.('.workbench-companion')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!latest.current.activeFilePath) return
        if (event.shiftKey) run(latest.current.saveAs)
        else run(latest.current.flush)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
  useEffect(() => {
    setSelectionCount(0)
  }, [doc.activeFilePath])
  return <section className="writing-workspace">
    <header className="writing-header">
      <div className="writing-document-title">
        <FileText size={16} aria-hidden="true" />
        <div className="truncate text-sm font-medium">{doc.activeFilePath?.split(/[\\/]/).pop()?.replace(/\.md$/i, '') || '文稿'}</div>
      </div>
      <nav className="writing-tools" aria-label="文稿工具">
        {!companionOpen && <IconButton ref={companionToggle} label="展开右侧边栏" aria-controls="workbench-companion" aria-expanded={false} className="writing-companion-toggle" onClick={onCompanionToggle}><PanelRightOpen size={18} /></IconButton>}
      </nav>
    </header>
    {doc.conflict && <div className="writing-conflict" role="alert"><p>{doc.conflict}</p><div className="flex flex-wrap gap-2 mt-2">
      <Button className="writing-button" onClick={() => run(() => doc.resolveConflict(false))}>使用我的内容（覆盖磁盘内容）</Button>
      <Button className="writing-button" onClick={() => run(() => doc.resolveConflict(true))}>使用磁盘内容（放弃我的修改）</Button>
      <Button className="writing-button" onClick={() => run(doc.saveAs)}>另存为…</Button>
    </div></div>}
    <div className="writing-body">
      <div className="writing-page" data-full-width={!companionOpen}>
        {!doc.activeFilePath && <div className="plot-reader-empty">{rootPath ? '选择或新建文稿' : '打开项目后开始写作'}</div>}
        {doc.activeFilePath && preferencesReady && <MarkdownEditor key={doc.sessionId} editRevision={doc.editRevision} onComposingChange={doc.setComposing} content={doc.content} onChange={doc.change} preferences={preferences} rootPath={rootPath} filePath={doc.activeFilePath} bgImage={bgImage} readOnly={doc.busy} selectedTextContext={selectedTextContext} onSelectedTextChange={onSelectedTextChange} command={command} onSelectionCount={setSelectionCount} editorLabel="文稿 Markdown 原文" />}
      </div>
    </div>
    <footer className="writing-footer">
      {doc.activeFilePath && <span>文稿 {count.toLocaleString()} 字符{selectionCount > 0 && ` · 选中 ${selectionCount} 字符`}{statistics && ` · 全书 ${(statistics.total + liveDelta).toLocaleString()} 字符`}</span>}
      {doc.activeFilePath && <Button className="writing-save-status" aria-label="保存文稿（Ctrl+S）" onClick={() => run(doc.flush)}><SaveStatus error={doc.saveState === 'conflict' || doc.saveState === 'error'} saving={doc.saveState === 'saving'} dirty={doc.saveState === 'dirty'}>{doc.status}</SaveStatus></Button>}
    </footer>
  </section>
}
