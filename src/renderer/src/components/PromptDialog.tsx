import { showError } from '../utils/toastManager'
import React, { useState, useEffect, useRef } from 'react'
import { Dialog } from './ui/Dialog'
import { Button, Input } from './ui/controls'
import { countTitleCharacters } from '../../../shared/title-constants'

interface PromptDialogProps {
  visible: boolean; title: string; defaultValue?: string; placeholder?: string; maxLength?: number; fileExtension?: '.md'
  onConfirm: (value: string) => void; onCancel: () => void
}

const PromptDialog: React.FC<PromptDialogProps> = ({ visible, title, defaultValue = '', placeholder, maxLength, fileExtension, onConfirm, onCancel }) => {
  const [inputValue, setInputValue] = useState('')
  const [validationError, setValidationError] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  useEffect(() => {
    if (visible) { setInputValue(defaultValue); setValidationError(false); composing.current = false; inputRef.current?.select() }
  }, [visible, defaultValue])
  const submit = () => {
    if (composing.current) return
    const value = inputValue.trim()
    if (!value) return
    const name = fileExtension && value.endsWith(fileExtension) ? value.slice(0, -fileExtension.length) : value
    const count = countTitleCharacters(name)
    if (maxLength && count > maxLength) { setValidationError(true); showError(`最多允许 ${maxLength} 个字符`); return }
    setValidationError(false); onConfirm(inputValue)
  }
  return <Dialog open={visible} title={title} onClose={onCancel} initialFocusRef={inputRef}
    footer={<><Button variant="secondary" onClick={onCancel}>取消</Button><Button variant="primary" onClick={submit} disabled={!inputValue.trim()}>确定</Button></>}>
    <Input ref={inputRef} className="w-full" aria-label={title} placeholder={placeholder} value={inputValue} aria-invalid={Boolean(validationError)}
      onChange={event => { setInputValue(event.target.value); setValidationError(false) }}
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
      onKeyDown={event => { if (!composing.current && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && event.key === 'Enter') { event.preventDefault(); submit() } }} />
  </Dialog>
}

export default PromptDialog
