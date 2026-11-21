import { useEffect, useRef, useState } from 'react'
import { flushEditorSaves } from '../hooks/useRecoverableSave'
import { flushProjectUIStates } from '../hooks/project-ui-state'
import { flushChatOperations } from '../features/chat/lifecycle'
import { showToast } from '../utils/toastManager'
import { settleEditorInputs } from '../hooks/editor-input'

export function useWorkspaceClose(blocked: () => boolean, lock: (value: boolean) => void) {
  const [visible, setVisible] = useState(false)
  const pendingConfirmation = useRef<((confirmed: boolean) => void) | null>(null)
  const answer = (confirmed: boolean) => {
    const resolve = pendingConfirmation.current
    pendingConfirmation.current = null
    setVisible(false)
    resolve?.(confirmed)
  }
  useEffect(() => {
    let closing = false
    let disposed = false
    const unsubscribe = window.electronAPI.onCloseRequested(reason => {
      if (closing) return
      if (blocked()) { showToast('info', '正在处理文稿，请稍后关闭'); return }
      closing = true
      void (async () => {
        let locked = false
        try {
          const running = await window.electronAPI.hasRunningTasks()
          if (disposed) return
          if (running) {
            const confirmed = await new Promise<boolean>(resolve => {
              pendingConfirmation.current = resolve
              setVisible(true)
            })
            if (!confirmed || disposed) return
          }
          await settleEditorInputs()
          lock(true)
          locked = true
          await flushChatOperations()
          await flushEditorSaves()
          await flushProjectUIStates()
          await window.electronAPI.completeClose(reason)
        } catch (error) { showToast('error', `关闭已暂停：${String(error)}`) }
        finally { if (locked) lock(false); closing = false }
      })()
    })
    return () => {
      disposed = true
      unsubscribe()
      pendingConfirmation.current?.(false)
      pendingConfirmation.current = null
    }
  }, [])
  return { visible, onConfirm: () => answer(true), onCancel: () => answer(false) }
}
