import React, { useId, useState, useEffect, useRef } from 'react'
import { Dialog } from './ui/Dialog'
import { Button, Input } from './ui/controls'
import { countTitleCharacters } from '../../../shared/title-constants'

interface PromptDialogProps {
  visible: boolean; title: string; defaultValue?: string; placeholder?: string; maxLength?: number; fileExtension?: '.md'
  onConfirm: (value: string) => void; onCancel: () => void
}

const PromptDialog: React.FC<PromptDialogProps> = ({ visible, title, defaultValue = '', placeholder, maxLength, fileExtension, onConfirm, onCancel }) => {
  const [inputValue, setInputValue] = useState('')
  const [validationError, setValidationError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const errorId = useId()
  useEffect(() => {
    if (visible) { setInputValue(defaultValue); setValidationError(''); composing.current = false; inputRef.current?.select() }
  }, [visible, defaultValue])
  const submit = () => {
    if (composing.current) return
    const value = inputValue.trim()
    if (!value) return
    const name = fileExtension && value.endsWith(fileExtension) ? value.slice(0, -fileExtension.length) : value
    const count = countTitleCharacters(name)
    if (maxLength && count > maxLength) { setValidationError(`最多允许 ${maxLength} 个字符，当前已输入 ${count} 个字符`); return }
    setValidationError(''); onConfirm(inputValue)
  }
  return <Dialog open={visible} title={title} onClose={onCancel} initialFocusRef={inputRef}
    footer={<><Button variant="secondary" onClick={onCancel}>取消</Button><Button variant="primary" onClick={submit} disabled={!inputValue.trim()}>确定</Button></>}>
    <Input ref={inputRef} className="w-full" aria-label={title} placeholder={placeholder} value={inputValue} aria-invalid={Boolean(validationError)} aria-describedby={validationError ? errorId : undefined}
      onChange={event => { setInputValue(event.target.value); setValidationError('') }}
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
      onKeyDown={event => { if (!composing.current && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && event.key === 'Enter') { event.preventDefault(); submit() } }} />
    {validationError && <p id={errorId} role="alert" className="mt-2 text-xs text-danger">{validationError}</p>}
  </Dialog>
}

export default PromptDialog
