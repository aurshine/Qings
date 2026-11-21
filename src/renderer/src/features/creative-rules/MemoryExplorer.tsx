import { FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/controls'
import type { CreativeMemoryController } from './useCreativeMemory'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'

export function MemoryExplorer({ rootPath, memory }: { rootPath: string | null; memory: CreativeMemoryController }) {
  const { items, selected, select, setDialog } = memory
  const context = useContextMenu<string>(rootPath)
  const target = items.find(item => item.path === context.menu?.target)
  return <>
    <header className="aw-explorer-header">
      <div className="aw-explorer-heading">
        <h2>长期记忆</h2>
        <span className="aw-explorer-count">{items.length}</span>
      </div>
      <IconButton label="新建资料" className="explorer-icon-button memory-create-button" disabled={!rootPath} onClick={() => setDialog({ action: 'create' })}><Plus size={15} aria-hidden="true" /></IconButton>
    </header>
    <nav className="memory-resource-list" aria-label="记忆文件">
      {items.map(item => {
        const name = item.name.replace(/\.md$/, '')
        return <div key={item.path} className="memory-resource-row" data-selected={item.path === selected.path}>
          <Button {...context.bind(item.path)} className="aw-list-item memory-resource-open" aria-pressed={item.path === selected.path} onClick={() => select(item)}>
            <FileText size={16} aria-hidden="true" /><span>{name}</span>
          </Button>
        </div>
      })}
      {!rootPath && <p className="aw-text-muted text-xs">打开作品项目后查看记忆</p>}
    </nav>
    {context.menu && target && <ContextMenu key={context.menu.instanceId} {...context.menu} title={target.name.replace(/\.md$/, '')} label="记忆文件操作" onClose={context.close}>
      <Button onClick={() => setDialog({ action: 'rename', target })}><Pencil size={15} />重命名</Button>
      <div role="separator" className="aw-menu-separator" />
      <Button className="aw-menu-danger" onClick={() => setDialog({ action: 'delete', target })}><Trash2 size={15} />删除</Button>
    </ContextMenu>}
  </>
}
