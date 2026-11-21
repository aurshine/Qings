import { acceptPlotCommit } from './plot-library-store'
import { plotDigest } from './plot-resources'
import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import { Button, IconButton, Input } from '../../components/ui/controls'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import React, { useState } from 'react'
import { GitBranchPlus, Link, List, Pencil, Search, Trash2 } from 'lucide-react'
import type { PlotSketchLibrary } from '../../global'
import { showToast } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import PromptDialog from '../../components/PromptDialog'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'

export type PlotSketchScope =
  | { kind: 'all' }
  | { kind: 'chain'; chainId: string }

interface PlotSketchExplorerProps {
  rootPath: string
  library: ProjectResourceSnapshot<PlotSketchLibrary> | null
  scope: PlotSketchScope
  onScopeChange: (scope: PlotSketchScope) => void
  onSketchSelect: (sketchId: string | null) => void
}

export const PlotSketchExplorer: React.FC<PlotSketchExplorerProps> = ({
  rootPath,
  library,
  scope,
  onScopeChange,
  onSketchSelect,
}) => {
  const loading = !library
  const [draggedChain, setDraggedChain] = useState<string | null>(null)
  const [dropChain, setDropChain] = useState<{ id: string; position: 'before' | 'after' } | null>(null)
  const [query, setQuery] = useState('')
  const [createChainOpen, setCreateChainOpen] = useState(false)
  const [renameChainId, setRenameChainId] = useState<string | null>(null)
  const [deleteChainId, setDeleteChainId] = useState<string | null>(null)
  const context = useContextMenu<string>(rootPath)


  const selectScope = (nextScope: PlotSketchScope) => {
    onScopeChange(nextScope)
    onSketchSelect(null)
  }

  const handleCreateChain = async (title: string) => {
    if (!rootPath || !library) return
    try {
      const result = acceptPlotCommit(await window.electronAPI.plotSketchCreateChain(rootPath, {
        title,
      }), rootPath)
      selectScope({ kind: 'chain', chainId: result.chain!.id })
      setCreateChainOpen(false)
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : '创建剧情链失败')
    }
  }

  const handleRenameChain = async (title: string) => {
    if (!rootPath || !library || !renameChainId) return
    try {
      const next = acceptPlotCommit(await window.electronAPI.plotSketchRenameChain(rootPath, {
        id: renameChainId,
        expectedDigest: await plotDigest(library.chains.find(chain => chain.id === renameChainId)),
        title,
      }), rootPath)
      if (scope.kind === 'chain' && scope.chainId === renameChainId && next.chain) {
        selectScope({ kind: 'chain', chainId: next.chain.id })
      }
      setRenameChainId(null)
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : '重命名剧情链失败')
    }
  }

  const handleDeleteChain = async () => {
    if (!rootPath || !library || !deleteChainId) return
    try {
      acceptPlotCommit(await window.electronAPI.plotSketchDeleteChain(rootPath, {
        id: deleteChainId,
        expectedDigest: await plotDigest(library.chains.find(chain => chain.id === deleteChainId)),
      }), rootPath)
      if (scope.kind === 'chain' && scope.chainId === deleteChainId) {
        selectScope({ kind: 'all' })
      }
      setDeleteChainId(null)
      showToast('info', '剧情链及链内草图已删除')
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : '删除剧情链失败')
    }
  }

  if (!rootPath) {
    return <div className="p-5 text-center text-xs aw-text-muted">请先打开项目目录</div>
  }

  library = library?.projectRef === rootPath && library.resourceId === 'plot-library' ? library : null
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const chains = library?.chains.filter(chain => chain.title.toLocaleLowerCase().includes(normalizedQuery)) ?? []
  const activeRenameChain = library?.chains.find(chain => chain.id === renameChainId)
  const activeDeleteChain = library?.chains.find(chain => chain.id === deleteChainId)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="aw-explorer-header">
        <div className="aw-explorer-heading">
          <h2>剧情草图</h2>
          <span className="aw-explorer-count">{library?.sketches.length ?? 0}</span>
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            label="新建剧情链"
            className="plot-create-chain explorer-icon-button"
            onClick={() => setCreateChainOpen(true)}
          >
            <GitBranchPlus size={16} />
          </IconButton>
        </div>
      </header>

      <div className="aw-explorer-search">
        <label className="aw-search-field">
          <Search size={13} className="aw-text-muted" />
          <Input
            className="flex-1"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="搜索剧情链"
          />
        </label>
      </div>

      <nav className="px-2 pt-1">
        <Button
          className="mb-1 flex w-full items-center gap-2 rounded-[var(--aw-radius-control)] px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--aw-hover-bg)]"
          style={scope.kind === 'all' ? { backgroundColor: 'var(--aw-active-bg)', color: 'var(--aw-active-fg)', fontWeight: 600 } : undefined}
          onClick={() => selectScope({ kind: 'all' })}
        >
          <List size={14} className={scope.kind === 'all' ? '' : 'aw-text-muted'} />
          <span className="flex-1">全部草图</span>
          <span className={scope.kind === 'all' ? 'tabular-nums' : 'aw-text-muted tabular-nums'}>{library?.sketches.length ?? 0}</span>
        </Button>
      </nav>

      <div className="mt-2 flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-4 py-1.5 text-xs font-semibold aw-text-muted">
          <span>剧情链</span>
          <span className="tabular-nums">{library?.chains.length ?? 0}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropChain(null) }}>
          {chains.map(chain => (
            <div
              key={chain.id}
              draggable={!query.trim()}
              onDragStart={event => { setDraggedChain(chain.id); setDropChain(null); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', chain.id) }}
              onDragEnd={() => { setDraggedChain(null); setDropChain(null) }}
              onDragOver={event => {
                if (!draggedChain || !library) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const bounds = event.currentTarget.getBoundingClientRect()
                const position = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
                const source = library.chains.findIndex(item => item.id === draggedChain)
                const target = library.chains.findIndex(item => item.id === chain.id) + (position === 'after' ? 1 : 0)
                setDropChain(target === source || target === source + 1 ? null : { id: chain.id, position })
              }}
              onDrop={event => {
                event.preventDefault()
                event.stopPropagation()
                setDraggedChain(null); setDropChain(null)
                if (!library || !draggedChain || draggedChain === chain.id) return
                const ids = library.chains.map(item => item.id).filter(id => id !== draggedChain)
                const after = event.clientY > event.currentTarget.getBoundingClientRect().top + event.currentTarget.getBoundingClientRect().height / 2
                ids.splice(ids.indexOf(chain.id) + (after ? 1 : 0), 0, draggedChain)
                if (ids.every((id, index) => id === library.chains[index].id)) return
                void plotDigest(library!.chains)
                  .then(expectedDigest => window.electronAPI.plotSketchConfigureChains(rootPath, { orderedChainIds: ids, expectedDigest }))
                  .then(reply => acceptPlotCommit(reply, rootPath))
                  .catch(error => showToast('error', String(error)))
              }}
              data-selected={scope.kind === 'chain' && scope.chainId === chain.id ? 'true' : undefined}
              data-drop-target={dropChain?.id === chain.id}
              data-drop-position={dropChain?.id === chain.id ? dropChain.position : undefined}

              className="plot-chain-row group mb-1 flex items-center hover:bg-[var(--aw-hover-bg)]"
              style={{ opacity: draggedChain === chain.id ? 0.4 : undefined, cursor: !query.trim() ? (draggedChain ? 'grabbing' : 'grab') : undefined }}
            >
              {dropChain?.id === chain.id && <span className="plot-chain-drop" aria-label="剧情链放置位置"><span className="plot-drop-dot" /><span className="plot-drop-line" /></span>}
              <Button
                {...context.bind(chain.id)}
                aria-pressed={scope.kind === 'chain' && scope.chainId === chain.id}
                className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-xs"
                style={{ cursor: 'inherit' }}
                onClick={() => selectScope({ kind: 'chain', chainId: chain.id })}
              >
                <Link size={14} className="flex-none aw-text-muted" />
                <span className="min-w-0 flex-1 truncate">{chain.title}</span>
                <span className="aw-text-muted">{chain.sketchIds.length}</span>
              </Button>
            </div>
          ))}
          {!loading && chains.length === 0 && (
            <div className="px-3 py-8 text-center text-xs aw-text-muted">
              {query.trim() ? '没有匹配的剧情链' : '还没有剧情链'}
            </div>
          )}
          {loading && <div className="px-3 py-8 text-center text-xs aw-text-muted">加载中…</div>}
        </div>
      </div>

      {context.menu && library?.chains.some(chain => chain.id === context.menu!.target) && <ContextMenu key={context.menu.instanceId} {...context.menu} title={library.chains.find(chain => chain.id === context.menu!.target)!.title} label="剧情链操作" onClose={context.close}>
        <Button onClick={() => setRenameChainId(context.menu!.target)}><Pencil size={15} />重命名剧情链</Button>
        <div role="separator" className="aw-menu-separator" />
        <Button className="aw-menu-danger" onClick={() => setDeleteChainId(context.menu!.target)}><Trash2 size={15} />删除剧情链</Button>
      </ContextMenu>}
      <PromptDialog
        visible={createChainOpen}
        title="新建剧情链"
        placeholder={`最多 ${TITLE_MAX_LENGTH} 个字符`}
        maxLength={TITLE_MAX_LENGTH}
        onConfirm={value => void handleCreateChain(value)}
        onCancel={() => setCreateChainOpen(false)}
      />
      <PromptDialog
        visible={Boolean(renameChainId)}
        title="重命名剧情链"
        placeholder={`最多 ${TITLE_MAX_LENGTH} 个字符`}
        maxLength={TITLE_MAX_LENGTH}
        defaultValue={activeRenameChain?.title}
        onConfirm={value => void handleRenameChain(value)}
        onCancel={() => setRenameChainId(null)}
      />
      <ConfirmDialog
        visible={Boolean(deleteChainId)}
        title="删除剧情链"
        message={`删除“${activeDeleteChain?.title ?? ''}”后，将删除其中全部 ${activeDeleteChain?.sketchIds.length ?? 0} 张草图，无法恢复。关联工作区文件不会删除。`}
        onConfirm={() => void handleDeleteChain()}
        onCancel={() => setDeleteChainId(null)}
      />
    </div>
  )
}
