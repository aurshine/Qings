import React from 'react'
import { Check, Copy, Edit3, Link, Trash2 } from 'lucide-react'
import { Button } from '../../components/ui/controls'
import { ContextMenu } from '../../components/ui/ContextMenu'
import type { PlotSketchSummary, PlotSketchLibrary } from '../../global'
import { displayTitle } from './plot-view-model'

interface SketchContextMenuProps {
  state: { x: number; y: number }
  sketch: PlotSketchSummary
  library: PlotSketchLibrary
  onClose: () => void
  onOpen: () => void
  onDuplicate: () => void
  onMove: (chainId: string) => void
  onDelete: () => void
}

export const SketchContextMenu: React.FC<SketchContextMenuProps> = ({
  state,
  sketch,
  library,
  onClose,
  onOpen,
  onDuplicate,
  onMove,
  onDelete,
}) => {
  const act = (action: () => void) => {
    onClose()
    action()
  }

  return (
    <ContextMenu x={state.x} y={state.y} title={displayTitle(sketch)} label={`${displayTitle(sketch)}的操作菜单`} onClose={onClose}>
        <Button className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--aw-hover-bg)]" role="menuitem" onClick={() => act(onOpen)}>
          <Edit3 size={14} className="aw-text-muted" />
          <span className="flex-1">打开并编辑</span>
        </Button>
        <Button className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--aw-hover-bg)]" role="menuitem" onClick={() => act(onDuplicate)}>
          <Copy size={14} className="aw-text-muted" />
          <span className="flex-1">创建副本</span>
        </Button>

        <div className="my-1 border-t" style={{ borderColor: 'var(--aw-border)' }} />
        <div className="px-3 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wider aw-text-muted">移动到</div>
        <div className="max-h-48 overflow-y-auto">
          {library.chains.map(chain => (
            <Button
              key={chain.id}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--aw-hover-bg)] ${sketch.chainId === chain.id ? 'text-accent' : ''}`}
              role="menuitem"
              onClick={() => act(() => onMove(chain.id))}
            >
              <Link size={14} className="aw-text-muted" />
              <span className="min-w-0 flex-1 truncate">{chain.title}</span>
              {sketch.chainId === chain.id && <Check size={13} />}
            </Button>
          ))}
        </div>

        <div className="my-1 border-t" style={{ borderColor: 'var(--aw-border)' }} />
        <Button className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-danger hover:bg-danger/10" role="menuitem" onClick={() => act(onDelete)}>
          <Trash2 size={14} />
          <span className="flex-1">删除草图</span>
        </Button>
    </ContextMenu>
  )
}
