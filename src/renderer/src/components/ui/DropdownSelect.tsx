import React, { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Button, IconButton } from './controls'
import { useDismissableLayer } from './useDismissableLayer'

export interface SelectOption {
  value: string; label: string; group?: string; description?: string
  action?: { label: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean }
}

export function DropdownSelect({ value, options, onChange, disabled, compact, placeholder = '请选择', label, add }: {
  value: string; options: SelectOption[]; onChange: (value: string) => void; disabled?: boolean; compact?: boolean; placeholder?: string; label?: string; add?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const selected = options.findIndex(option => option.value === value)
  useDismissableLayer(ref, open, () => setOpen(false), trigger)
  useEffect(() => {
    if (disabled || !options.length) setOpen(false)
    if (open) { setActive(Math.max(0, selected)); document.getElementById(`${listId}-${Math.max(0, selected)}`)?.scrollIntoView({ block: 'nearest' }) }
  }, [open, selected, disabled, options.length, listId])
  const move = (index: number) => {
    setActive(index)
    document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' })
  }
  const show = () => { setActive(Math.max(0, selected)); setOpen(true) }
  const select = (index: number) => { if (options[index]) onChange(options[index].value); setOpen(false); trigger.current?.focus() }
  return <div ref={ref} className={add ? 'aw-select aw-select-add' : 'aw-select'} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
  }}>
    <Button ref={trigger} className="aw-select-trigger" density={compact ? 'compact' : 'comfortable'} disabled={disabled || !options.length}
      role="combobox" aria-label={label ?? placeholder} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-activedescendant={open ? `${listId}-${active}` : undefined} onClick={() => open ? setOpen(false) : show()}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || !options.length) return
        if (event.key === 'Tab') { if (!options.some(option => option.action)) setOpen(false); return }
        if (['Enter', ' '].includes(event.key)) { event.preventDefault(); if (open) select(active); else show(); return }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault()
          if (!open) { show(); return }
          move(event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
        } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
          const index = options.findIndex((option, index) => index > active && option.label.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()))
          if (index >= 0) { event.preventDefault(); if (!open) show(); move(index) }
        }
      }}>
      {add && <Plus size={15} aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate">{options[selected]?.label ?? placeholder}</span>
      {options[selected]?.group && <span className="aw-text-muted truncate max-w-[35%]">{options[selected].group}</span>}
      {!add && <ChevronDown size={16} aria-hidden="true" className={open ? 'rotate-180' : ''} />}
    </Button>
    {open && <div className="aw-popover aw-select-popup"><div id={listId} role="listbox" aria-label={label ?? placeholder} className="aw-select-options">
      {options.map((option, index) => <React.Fragment key={option.value}>
        {option.group && option.group !== options[index - 1]?.group && <div className="aw-select-group">{option.group}</div>}
        <div className="aw-select-row" role="presentation">
        <Button id={`${listId}-${index}`} role="option" aria-selected={index === selected} tabIndex={-1} className="aw-select-option"
          data-active={index === active} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => select(index)}>
          <span className="min-w-0 flex-1"><span className="block truncate">{option.label}</span>{option.description && <span className="block aw-text-muted text-xs">{option.description}</span>}</span>
          {index === selected && <Check size={16} aria-hidden="true" />}
        </Button>
        {option.action && <IconButton label={option.action.label} disabled={option.action.disabled} className="aw-select-action text-danger"
          onClick={() => { setOpen(false); trigger.current?.focus(); option.action?.onClick() }}>
          {option.action.icon}
        </IconButton>}
        </div>
      </React.Fragment>)}
    </div></div>}
  </div>
}
