import React, { useRef } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Dialog } from './ui/Dialog'
import { Button } from './ui/controls'

interface ConfirmDialogProps {
  visible: boolean; title: string; message: string; confirmLabel?: string; cancelLabel?: string; isDanger?: boolean
  onConfirm: () => void; onCancel: () => void
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ visible, title, message, confirmLabel = '确认删除', cancelLabel = '取消', isDanger = true, onConfirm, onCancel }) => {
  const cancel = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  return <Dialog open={visible} title={title} role="alertdialog" onClose={onCancel} initialFocusRef={isDanger ? cancel : confirm}
    footer={<><Button ref={cancel} variant="secondary" onClick={onCancel}>{cancelLabel}</Button><Button ref={confirm} variant={isDanger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button></>}>
    <p className="flex items-start gap-3 text-sm text-muted leading-relaxed">{isDanger && <AlertTriangle size={20} className="text-danger shrink-0" aria-hidden="true" />}<span>{message}</span></p>
  </Dialog>
}

export default ConfirmDialog
