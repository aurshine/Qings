import { logError } from '../desktop/debug-log'
import { drainProjectResources } from '../project/project-lifecycle'
import { completeWindowClose, handleTrustedIpc, markWindowThemeReady } from '../desktop/window'
import { cancelAllBackgroundMemory, hasRunningChats } from '../llm/conversation'
import { appUpdate } from '../desktop/app-update'

export function registerAppHandlers(): void {
  handleTrustedIpc('app:updateState', () => appUpdate.state())
  handleTrustedIpc('app:checkUpdate', () => appUpdate.check())
  handleTrustedIpc('app:downloadUpdate', () => appUpdate.download())
  handleTrustedIpc('app:requestUpdate', event => {
    if (!appUpdate.state().readyVersion) throw new Error('请先下载并校验更新包')
    event.sender.send('app:closeRequested', 'update')
  })
  handleTrustedIpc('app:completeClose', async (event, reason?: unknown) => {
    if (reason !== undefined && reason !== 'update') throw new Error('关闭请求无效')
    await cancelAllBackgroundMemory()
    await drainProjectResources()
    if (reason === 'update') {
      if (hasRunningChats()) throw new Error('AI 任务仍在结束，请稍后更新')
      appUpdate.apply()
    }
    completeWindowClose(event.sender.id)
  })
  handleTrustedIpc('app:reportError', (_event, area: string, message: string) => {
    if (typeof area !== 'string' || typeof message !== 'string') return
    logError('renderer', new Error(message.slice(0, 4000)), { area: area.slice(0, 100) })
  })
  handleTrustedIpc('app:hasRunningTasks', () => hasRunningChats())
  handleTrustedIpc('app:showWhenReady', event => {
    markWindowThemeReady(event.sender.id)
  })
}
