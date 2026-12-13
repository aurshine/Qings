import React from 'react'

type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger'
  density?: 'compact' | 'comfortable'
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'ghost', density = 'compact', className = '', type = 'button', ...props }, ref) {
  return <button ref={ref} type={type} data-variant={variant} data-density={density} className={`aw-button ${className}`} {...props} />
})

export const IconButton = React.forwardRef<HTMLButtonElement, ButtonProps & { label: string }>(function IconButton({ label, className = '', ...props }, ref) {
  return <Button ref={ref} aria-label={label} className={`aw-icon-button ${className}`} {...props} />
})

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className = '', ...props }, ref) {
  if (props.type === 'range' && props.value !== undefined && Number(props.max) > Number(props.min)) {
    const fraction = (Number(props.value) - Number(props.min)) / (Number(props.max) - Number(props.min))
    props.style = { ...props.style, '--aw-range-fill': fraction * 100 + '%' } as React.CSSProperties
  }
  return <input ref={ref} className={`aw-input ${className}`} aria-label={props['aria-label'] ?? props.placeholder} {...props} />
})

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className = '', ...props }, ref) {
  return <select ref={ref} className={`aw-input ${className}`} {...props} />
})

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className = '', ...props }, ref) {
  return <textarea ref={ref} className={`aw-input ${className}`} {...props} />
})

export function SaveStatus({ saving = false, dirty = false, error = false, loading = false, children }: {
  saving?: boolean; dirty?: boolean; error?: boolean; loading?: boolean; children?: React.ReactNode
}) {
  const state = error ? 'error' : loading ? 'loading' : saving ? 'saving' : dirty ? 'dirty' : 'saved'
  return <span className="aw-save-status" role="status" aria-live="polite" data-state={state}>
    <span className="aw-status-dot" aria-hidden="true" />
    {children ?? { error: '保存失败', loading: '正在读取…', saving: '正在保存…', dirty: '等待保存', saved: '已保存' }[state]}
  </span>
}

export function SettingsSwitch({ checked, label, disabled, onChange }: {
  checked: boolean; label: string; disabled?: boolean; onChange: (checked: boolean) => void
}) {
  return <Button className="aw-settings-switch" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}>
    <span>{label}</span>
    <span className="aw-settings-switch-track" aria-hidden="true"><span className="aw-settings-switch-thumb" /></span>
  </Button>
}

export function SegmentedControl<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: Array<{ value: T; label: string; icon?: React.ReactNode }>; onChange: (value: T) => void
}) {
  return <div className="aw-segmented" role="group" aria-label={label}>
    {options.map((option, index) => <Button key={option.value} aria-pressed={value === option.value} tabIndex={value === option.value ? 0 : -1}
      onClick={() => onChange(option.value)} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length
        onChange(options[next].value)
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
      }}>{option.icon}{option.label}</Button>)}
  </div>
}
