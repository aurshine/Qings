import React, { useRef, useState } from 'react'
import { MoreHorizontal, PanelRightClose } from 'lucide-react'
import { Button, IconButton } from './ui/controls'
import { MenuSurface } from './ui/Menu'

interface CompanionPanel<T extends string> {
  id: T
  label: string
  icon: React.ReactNode
  content: React.ReactNode
}

export function WorkbenchCompanion<T extends string>({ panels, value, onChange, visible, fullPage, collapsed, onCollapse }: {
  panels: CompanionPanel<T>[]
  value: T
  onChange: (value: T) => void
  visible: boolean
  fullPage: boolean
  collapsed: boolean
  onCollapse: () => void
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const moreTrigger = useRef<HTMLButtonElement>(null)
  const primary = panels.slice(0, 3)
  const overflow = panels.slice(3)
  const active = panels.find(panel => panel.id === value)
  const change = (id: T) => { setMoreOpen(false); onChange(id) }

  return <aside id="workbench-companion" className={`workbench-companion ${fullPage ? 'is-full-page' : 'is-side'} ${visible ? '' : 'hidden'} ${collapsed ? 'is-collapsed' : ''}`}
    aria-hidden={!visible || collapsed} inert={!visible || collapsed} aria-label={`${active?.label ?? '辅助工作区'}视图`}>
    {!fullPage && <div className="companion-tabs">
      <nav className="companion-tablist" role="tablist" aria-label="右侧工具切换">
        {primary.map((panel, index) => <Button key={panel.id} className="companion-tab" role="tab"
          id={`companion-tab-${panel.id}`} aria-controls={`companion-panel-${panel.id}`} aria-selected={value === panel.id}
          tabIndex={value === panel.id || (index === 0 && !primary.some(item => item.id === value)) ? 0 : -1}
          aria-label={panel.label} onClick={() => change(panel.id)} onKeyDown={event => {
            if (event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? primary.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + primary.length) % primary.length
            change(primary[next].id)
            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
          }}>{panel.icon}<span>{panel.label}</span></Button>)}
      </nav>
      {overflow.length > 0 && <div className="companion-more">
        <IconButton ref={moreTrigger} label={overflow.some(panel => panel.id === value) ? `更多工具 · ${active?.label}` : '更多工具'}
          id="companion-tab-more" aria-pressed={overflow.some(panel => panel.id === value)} aria-controls={`companion-panel-${overflow.some(panel => panel.id === value) ? value : overflow[0].id}`}
          aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen(open => !open)}><MoreHorizontal size={16} /></IconButton>
        {moreOpen && <MenuSurface label="更多工具" className="companion-more-menu" triggerRef={moreTrigger} onClose={() => setMoreOpen(false)}>
          {overflow.map(panel => <Button key={panel.id} aria-current={value === panel.id ? 'page' : undefined} onClick={() => change(panel.id)}>{panel.icon}<span>{panel.label}</span></Button>)}
        </MenuSurface>}
      </div>}
      <IconButton label="收起右侧边栏" aria-controls="workbench-companion" className="companion-collapse-button" onClick={onCollapse}><PanelRightClose size={18} /></IconButton>
    </div>}
    <div className="companion-content">
      {panels.map(panel => <div key={panel.id} id={`companion-panel-${panel.id}`} className={`companion-panel companion-${panel.id} ${value === panel.id ? '' : 'hidden'}`}
        role={fullPage ? undefined : 'tabpanel'} aria-labelledby={fullPage ? undefined : primary.some(item => item.id === panel.id) ? `companion-tab-${panel.id}` : 'companion-tab-more'}
        aria-hidden={value !== panel.id} inert={value !== panel.id}>{panel.content}</div>)}
    </div>
  </aside>
}
