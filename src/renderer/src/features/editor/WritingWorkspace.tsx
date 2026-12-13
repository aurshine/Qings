import { workspaceLabels, type WorkspaceArea } from '../../../../shared/workspace-area'
import { Button, IconButton, SaveStatus } from '../../components/ui/controls'
import React, { useEffect, useRef, useState } from 'react'
import { FileText, FilePlus2, FolderOpen, PanelRightOpen } from 'lucide-react'
import { Landscape } from '../../components/Landscape'
import type { EditorView } from '@codemirror/view'
import type { Comparison } from '../../workbench/comparison'
import { ManuscriptComparison } from './ManuscriptComparison'
import type { Annotations } from './useAnnotations'
import { annotationRange } from '../../components/markdown-editor/annotation-state'
import { MarkdownEditor } from '../../components/markdown-editor/MarkdownEditor'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { useWorkspaceResources } from '../../hooks/workspace-resources'
import { useManuscript } from './useManuscript'
import type { EditorCommand } from '../../components/markdown-editor/editor-contract'
import { showError } from '../../utils/toastManager'

export type DocumentJump = EditorCommand & { action: 'jump'; path: string; line: number }

interface Props {
  notes?: Annotations
  comparison?: Comparison | null
  onCloseComparison?: () => void
  area?: WorkspaceArea
  manuscript: ReturnType<typeof useManuscript>
  rootPath: string | null
  bgImage: string | null
  jumpLine: DocumentJump | null
  onStartWriting: () => void
  companionOpen: boolean
  onCompanionToggle: () => void
}

export function WritingWorkspace({ notes, comparison, onCloseComparison, area = 'fiction', manuscript: doc, rootPath, bgImage, jumpLine, onStartWriting, companionOpen, onCompanionToggle }: Props) {
  const currentView = useRef<EditorView | null>(null)
  const addAnnotation = () => {
    const state = currentView.current?.state
    if (!state || !notes?.session?.loaded || !doc.activeFilePath) return
    const { from, to } = state.selection.main
    const range = annotationRange(state.doc, from, to)
    if (!range.quote.trim()) return
    notes.add({ ...range, id: crypto.randomUUID(), original: range.quote, comment: '', path: doc.activeFilePath, resolved: false, detached: false })
  }
  const companionToggle = useRef<HTMLButtonElement>(null)
  const wasCompanionOpen = useRef(companionOpen)
  const command = jumpLine?.path === doc.activeFilePath ? jumpLine : null
  const [selectionCount, setSelectionCount] = useState(0)
  const { preferences, ready: preferencesReady } = useWritingPreferences(rootPath)
  const count = doc.count
  const { statistics } = useWorkspaceResources(area === 'fiction' ? rootPath : null)
  const liveDelta = doc.activeFilePath ? count - (statistics?.files[doc.activeFilePath] ?? 0) : 0
  const latest = useRef(doc)
  latest.current = doc
  const run = (task: () => Promise<unknown>) => void task().catch(error => showError('文稿操作失败', error))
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
        <div className="truncate text-sm font-medium">{doc.activeFilePath?.split('/').slice(2).join(' / ').replace(/\.md$/i, '') || workspaceLabels[area]}</div>
      </div>
      <nav className="writing-tools" aria-label="文稿工具">
        {area === 'fiction' && !companionOpen && <IconButton ref={companionToggle} label="展开右侧边栏" aria-controls="workbench-companion" aria-expanded={false} className="writing-companion-toggle" onClick={onCompanionToggle}><PanelRightOpen size={18} /></IconButton>}
      </nav>
    </header>
    {doc.conflict && <div className="writing-conflict flex flex-wrap gap-2">
      <Button className="writing-button" onClick={() => run(() => doc.resolveConflict(false))}>使用我的内容（覆盖磁盘内容）</Button>
      <Button className="writing-button" onClick={() => run(() => doc.resolveConflict(true))}>使用磁盘内容（放弃我的修改）</Button>
      <Button className="writing-button" onClick={() => run(doc.saveAs)}>另存为…</Button>
    </div>}
    <div className="writing-body">
      {comparison && comparison.path === doc.activeFilePath && rootPath && preferencesReady && onCloseComparison &&
        <ManuscriptComparison key={comparison.requestId + doc.sessionId} request={comparison} root={rootPath}
          current={currentView} content={doc.content} preferences={preferences} blocked={doc.busy || !!doc.conflict}
          onClose={onCloseComparison} />}
      <div className="writing-page" data-full-width={!companionOpen}>
        {!doc.activeFilePath && <div className="writing-empty">
          <Landscape />
          <h2>{rootPath ? '选择或新建' + workspaceLabels[area] + '文件' : '打开项目后开始写作'}</h2>
          {(rootPath || area === 'fiction') && <Button variant="primary" onClick={onStartWriting}>
            {rootPath ? <><FilePlus2 size={16} />新建{workspaceLabels[area]}</> : <><FolderOpen size={16} />打开项目</>}
          </Button>}
        </div>}
        {doc.activeFilePath && preferencesReady && <MarkdownEditor viewRef={currentView}
          annotations={notes?.current} onTrackAnnotations={notes?.track} onShowAnnotation={notes?.reveal}
          onAddAnnotation={notes?.session?.loaded && !doc.busy ? addAnnotation : undefined}
          key={doc.sessionId} editRevision={doc.editRevision} onComposingChange={doc.setComposing} content={doc.content} onChange={doc.change} preferences={preferences} rootPath={rootPath} filePath={doc.activeFilePath} bgImage={bgImage} readOnly={doc.busy} command={command} onSelectionCount={setSelectionCount} editorLabel={area === 'fiction' ? '文稿 Markdown 原文' : workspaceLabels[area] + ' Markdown 原文'} />}
      </div>
    </div>
    <footer className="writing-footer">
      {doc.activeFilePath && <span>{workspaceLabels[area]} {count.toLocaleString()} 字符{selectionCount > 0 && ` · 选中 ${selectionCount} 字符`}{statistics && doc.activeFilePath.endsWith('.md') && ` · 全书 ${(statistics.total + liveDelta).toLocaleString()} 字符`}</span>}
      {doc.activeFilePath && <Button className="writing-save-status" aria-label="保存文稿（Ctrl+S）" onClick={() => run(doc.flush)}><SaveStatus error={doc.saveState === 'conflict' || doc.saveState === 'error'} saving={doc.saveState === 'saving'} dirty={doc.saveState === 'dirty'}>{doc.status}</SaveStatus></Button>}
    </footer>
  </section>
}
