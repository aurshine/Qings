import React, { useEffect, useRef, useState } from 'react'
import { ArrowDown, Check, ChevronDown, Plus } from 'lucide-react'
import { Button } from '../../components/ui/controls'
import { MenuSurface } from '../../components/ui/Menu'
import type { PlotSketchSummary } from '../../global'
import { displayTitle } from './plot-view-model'

type SelectTone = 'blue' | 'amber' | 'violet' | 'emerald' | 'red' | 'neutral'

function toneClass(tone: SelectTone, selected = false): string {
  if (tone === 'amber') return selected ? 'border-warning/35 bg-warning/15 text-warning' : 'text-warning'
  if (tone === 'violet') return selected ? 'border-accent/35 bg-accent/15 text-accent' : 'text-accent'
  if (tone === 'emerald') return selected ? 'border-success/35 bg-success/15 text-success' : 'text-success'
  if (tone === 'red') return selected ? 'border-danger/35 bg-danger/15 text-danger' : 'text-danger'
  if (tone === 'blue') return selected ? 'border-accent/35 bg-accent/15 text-accent' : 'text-accent'
  return selected ? 'border-[var(--aw-border)] bg-[var(--aw-hover-bg)]' : ''
}


interface SketchSelectOption {
  value: string
  label: string
  tone?: SelectTone
  icon?: React.ReactNode
}

interface SketchSelectProps {
  value: string
  options: SketchSelectOption[]
  onChange: (value: string) => void
  ariaLabel: string
  layout?: 'list' | 'grid'
  menuLabel?: string
}

export const SketchSelect: React.FC<SketchSelectProps> = ({ value, options, onChange, ariaLabel, layout = 'list', menuLabel }) => {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = options.find(option => option.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return
      setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        className={`flex min-h-8 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none transition-colors hover:brightness-110 ${toneClass(selected?.tone ?? 'neutral', true)}`}
        onClick={() => setOpen(current => !current)}
      >
        {selected?.icon ?? (selected?.tone && <span className={`h-1.5 w-1.5 rounded-full bg-current ${toneClass(selected.tone)}`} />)}
        <span className="max-w-40 truncate">{selected?.label}</span>
        <ChevronDown size={12} className={`ml-0.5 aw-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </Button>
      {open && (
        <div
          className={`absolute top-[calc(100%+6px)] z-50 overflow-hidden rounded-2xl border p-2 shadow-2xl ${layout === 'grid' ? 'right-0 w-64' : 'left-0 min-w-full'}`}
          style={{ borderColor: 'var(--aw-border)', backgroundColor: 'var(--aw-bg)' }}
        >
          {menuLabel && <div className="px-2 pb-2 pt-1 text-xs font-semibold uppercase tracking-[0.14em] aw-text-muted">{menuLabel}</div>}
          <div className={layout === 'grid' ? 'grid grid-cols-2 gap-1.5' : 'space-y-0.5'}>
            {options.map(option => {
              const active = option.value === value
              return (
                <Button
                  key={option.value}
                  type="button"
                  className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left text-xs transition-all ${
                    active
                      ? toneClass(option.tone ?? 'neutral', true)
                      : `border-transparent hover:border-[var(--aw-border)] hover:bg-[var(--aw-hover-bg)] ${layout === 'list' && option.tone ? toneClass(option.tone) : ''}`
                  }`}
                  onClick={() => {
                    onChange(option.value)
                    setOpen(false)
                  }}
                >
                  {option.icon
                    ? <span className={active ? '' : 'text-accent'}>{option.icon}</span>
                    : <span className={`h-2 w-2 flex-none rounded-full ${option.tone ? 'bg-current' : 'border border-current aw-text-muted'}`} />}
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  {active && <Check size={13} className="flex-none" />}
                </Button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}


interface InsertControlProps {
  open: boolean
  otherSketches: PlotSketchSummary[]
  dragActive: boolean
  dropActive: boolean
  onToggle: () => void
  onCreate: () => void
  onInsert: (id: string) => void
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void
  onDrop: (event: React.DragEvent<HTMLDivElement>) => void
}

export const InsertControl: React.FC<InsertControlProps> = ({
  open,
  otherSketches,
  dragActive,
  dropActive,
  onToggle,
  onCreate,
  onInsert,
  onDragOver,
  onDrop,
}) => (
  <div
    className={`relative flex min-h-6 items-center justify-center transition-all duration-150 ${dragActive ? 'cursor-grabbing' : ''}`}
    onDragOver={onDragOver}
    onDrop={onDrop}
  >
    {dragActive ? (
      dropActive && <div className="plot-drop-indicator" aria-label="草图放置位置">
        <span className="plot-drop-dot" /><span className="plot-drop-line" /><span className="plot-drop-label">松开放到此处</span>
      </div>
    ) : (
      <>
        <div className="absolute inset-x-8 top-1/2 border-t opacity-0 transition-opacity hover:opacity-100" style={{ borderColor: 'var(--aw-border)' }} />
        <Button variant={open ? 'primary' : 'secondary'} aria-haspopup="menu" aria-expanded={open} className={`relative z-10 flex items-center gap-1 border px-2 py-1 text-xs transition-all ${open ? 'opacity-100' : 'opacity-0 hover:opacity-100 focus-visible:opacity-100'}`} onClick={onToggle}>
          <Plus size={11} />插入
        </Button>
      </>
    )}
    {open && !dragActive && (
      <MenuSurface label="插入草图" onClose={onToggle} className="absolute left-1/2 top-10 z-30 w-72 -translate-x-1/2">
        <Button className="flex w-full items-center gap-2 border-b px-3 py-2.5 text-left text-xs hover:bg-[var(--aw-hover-bg)]" style={{ borderColor: 'var(--aw-border)' }} onClick={onCreate}>
          <Plus size={14} className="text-accent" />新建草图并插入这里
        </Button>
        <div className="px-3 pb-1 pt-2 text-xs uppercase tracking-wider aw-text-muted">从其他剧情链草图选择</div>
        <div className="max-h-48 overflow-y-auto p-1.5">
          {otherSketches.map(sketch => (
            <Button key={sketch.id} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-[var(--aw-hover-bg)]" onClick={() => onInsert(sketch.id)}>
              <ArrowDown size={12} className="flex-none aw-text-muted" />
              <span className="truncate">{displayTitle(sketch)}</span>
            </Button>
          ))}
          {otherSketches.length === 0 && <div className="px-3 py-4 text-center text-xs aw-text-muted">没有可插入的其他剧情链草图</div>}
        </div>
      </MenuSurface>
    )}
  </div>
)
