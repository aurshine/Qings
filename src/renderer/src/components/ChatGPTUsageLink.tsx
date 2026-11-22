import { Button } from './ui/controls'
import { showError } from '../utils/toastManager'

export function ChatGPTUsageLink({ rootPath }: { rootPath: string | null }) {
  if (!rootPath) return null
  return (
    <div className="chatgpt-usage flex flex-wrap items-center gap-1 text-xs aw-text-muted">
      <span>正在使用 ChatGPT 套餐</span>
      <Button type="button" onClick={() => { void window.electronAPI.openChatGPTUsage(rootPath).catch(error => showError('打开 ChatGPT 用量页面失败', error)) }}>管理用量</Button>
    </div>
  )
}
