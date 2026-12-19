import { useState } from 'react'
import { ArrowLeft, ChevronRight, FileText, Folder } from 'lucide-react'
import { MarkdownEditor } from '../../components/markdown-editor/MarkdownEditor'
import { DocumentConflictActions, DocumentSaveStatus, runDocumentTask } from './DocumentSave'
import type { useManuscript } from './useManuscript'
import { Button, IconButton } from '../../components/ui/controls'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { useWorkspaceResources } from './useWorkspaceResources'
import './backstage-panel.css'

interface Props {
  rootPath: string
  doc: ReturnType<typeof useManuscript>
  active: boolean
}

export function BackstagePanel({ rootPath, doc, active }: Props) {
  const [directory, setDirectory] = useState<string | null>('/backstage')
  const path = directory === null ? doc.activeFilePath : null
  const location = path ?? directory ?? '/backstage'
  const { tree } = useWorkspaceResources(active && !path ? rootPath : null, 'backstage')
  const { preferences, ready } = useWritingPreferences(active && path ? rootPath : null)
  if (!active) return null

  let entries = tree
  if (!path) {
    for (const name of location.split('/').slice(2)) entries = entries.find(entry => entry.name === name)?.children ?? []
  }
  const ancestors = location.split('/').slice(2)
  const title = ancestors.pop()?.replace(/\.md$/, '')
  const back = () => setDirectory(location.slice(0, location.lastIndexOf('/')))
  const open = async (file: string) => {
    if (await doc.open(file) || doc.conflict) setDirectory(null)
  }
  return <section className="flex h-full min-h-0 flex-col" aria-label="幕后企划" onKeyDown={event => {
    if (path && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      runDocumentTask(event.shiftKey ? doc.saveAs : doc.flush)
    }
  }}>
    {title !== undefined && <header className="backstage-panel-header">
      <IconButton label="返回" onClick={back}><ArrowLeft aria-hidden="true" /></IconButton>
      <div className="min-w-0 flex-1">
        {ancestors.length > 0 && <div className="backstage-panel-path truncate">{ancestors.join(' / ')}</div>}
        <h2 className="backstage-panel-title truncate">{title}</h2>
      </div>
      {path && <DocumentSaveStatus doc={doc} />}
    </header>}
    {path ? <>
      <DocumentConflictActions doc={doc} />
      {ready && <MarkdownEditor key={doc.sessionId} rootPath={rootPath} filePath={path}
        content={doc.content} editRevision={doc.editRevision} onChange={doc.change}
        onComposingChange={doc.setComposing} readOnly={doc.busy} preferences={preferences}
        editorLabel="幕后企划 Markdown 原文" />}
    </> : <ul key={location} className="backstage-panel-list" aria-label="企划条目">{entries.map(entry => (
        <li key={entry.path} className="backstage-panel-row">
          <Button className="backstage-panel-item" disabled={doc.busy} onClick={() => void open(entry.path)}>
            <span className="backstage-panel-icon" data-folder={entry.isDirectory} aria-hidden="true">
              {entry.isDirectory ? <Folder size={16} /> : <FileText size={16} />}
            </span>
            <span className="backstage-panel-label truncate">{entry.isDirectory ? entry.name : entry.name.replace(/\.md$/i, '')}</span>
          </Button>
          {entry.isDirectory && <Button className="backstage-panel-enter" aria-label={'进入' + entry.name} onClick={() => setDirectory(entry.path)}>
            {entry.children?.length}
            <ChevronRight size={15} aria-hidden="true" />
          </Button>}
        </li>
      ))}</ul>}
  </section>
}
