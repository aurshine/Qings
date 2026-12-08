import { RotateCw } from 'lucide-react'
import type { ModelRetryMessage } from '../../../../shared/app-contracts'

const RETRY_STATUS = {
  running: '重试中',
  success: '已恢复',
  error: '重试失败',
  stopped: '已停止',
  interrupted: '已中断',
} satisfies Record<ModelRetryMessage['status'], string>

export function ModelRetryCard({ message }: { message: ModelRetryMessage }) {
  return <div className="chat-tool-card chat-model-retry-card" data-state={message.status}>
    <div className="chat-model-retry-row">
      <span className="chat-tool-icon"><RotateCw size={15} aria-hidden="true" /></span>
      <span className="chat-tool-title">
        <strong>模型请求重试</strong>
        <span>{message.attempt}/{message.maxAttempts}</span>
      </span>
      <span className="chat-tool-status">{RETRY_STATUS[message.status]}</span>
    </div>
  </div>
}
