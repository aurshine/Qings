import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, FileText, Folder } from 'lucide-react'
import { MarkdownReading } from '../../components/MarkdownReading'
import { Button, IconButton } from '../../components/ui/controls'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { useWorkspaceResources } from './useWorkspaceResources'
import './backstage-reader.css'

function ReadingBody({ root, path }: { root: string; path: string }) {
  const [body, setBody] = useState<string | null>(null)
  const [error, setError] = useState('')
  const { preferences } = useWritingPreferences(root)
  useEffect(() => {
    let request = 0
    const read = async () => {
      const id = ++request
      try {
        const result = await window.electronAPI.readManuscript(path, root)
        if (id === request) { setBody(result.content); setError('') }
      } catch (cause) { if (id === request) setError(String(cause)) }
    }
    void read()
    const dispose = window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef === root && (event.path === path || event.resourceIds?.includes(path))) void read()
    })
    return () => { ++request; dispose() }
  }, [root, path])
  if (error) return <p role="alert">{error}</p>
  return body === null ? <p role="status">正在读取…</p> : <MarkdownReading content={body} preferences={preferences} label="幕后企划阅读视图" />
}

export function BackstageReader({ rootPath }: { rootPath: string }) {
  const { tree } = useWorkspaceResources(rootPath, 'backstage')
  const [directory, setDirectory] = useState('/backstage')
  const [document, setDocument] = useState('')
  let entries = tree
  for (const name of directory.split('/').slice(2)) entries = entries.find(entry => entry.name === name)?.children ?? []
  const ancestors = (document || directory).split('/').slice(2)
  const title = ancestors.pop()?.replace(/\.md$/, '')
  const back = () => {
    if (document) setDocument('')
    else setDirectory(directory.slice(0, directory.lastIndexOf('/')))
  }
  return <section className="flex h-full min-h-0 flex-col" aria-label="幕后企划阅读">
    {title !== undefined && <header className="backstage-reader-header">
      <IconButton label="返回" onClick={back}><ArrowLeft aria-hidden="true" /></IconButton>
      <div className="min-w-0">
        {ancestors.length > 0 && <div className="backstage-reader-path truncate">{ancestors.join(' / ')}</div>}
        <h2 className="backstage-reader-title truncate">{title}</h2>
      </div>
    </header>}
    {document ? <div className="min-h-0 flex-1 overflow-auto"><ReadingBody key={document} root={rootPath} path={document} /></div>
      : <ul key={directory} className="backstage-reader-list" aria-label="企划条目">{entries.map(entry => (
        <li key={entry.path} className="backstage-reader-row">
          <Button className="backstage-reader-item" onClick={() => setDocument(entry.path)}>
            <span className="backstage-reader-icon" data-folder={entry.isDirectory} aria-hidden="true">
              {entry.isDirectory ? <Folder size={16} /> : <FileText size={16} />}
            </span>
            <span className="backstage-reader-label truncate">{entry.isDirectory ? entry.name : entry.name.replace(/\.md$/i, '')}</span>
          </Button>
          {entry.isDirectory && <Button className="backstage-reader-enter" aria-label={'进入' + entry.name} onClick={() => setDirectory(entry.path)}>
            {entry.children?.length}
            <ChevronRight size={15} aria-hidden="true" />
          </Button>}
        </li>
      ))}</ul>}
  </section>
}
