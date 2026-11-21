import React from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import type { useWorkspaceClose } from './useWorkspaceClose'

export function WorkspaceCloseDialog(props: ReturnType<typeof useWorkspaceClose>) {
  return <ConfirmDialog {...props} title="还有任务正在运行"
    message="退出将停止当前任务。已开始的操作会先完成收尾并保存，再退出 Qings。"
    cancelLabel="取消退出" confirmLabel="停止任务并退出" />
}
