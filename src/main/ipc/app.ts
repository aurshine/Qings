import { handleTrustedIpc, markWindowThemeReady } from '../desktop/window'
import { hasRunningChats } from '../llm/conversation'
import { appUpdate } from '../desktop/app-update'

export function registerAppHandlers(): void {
  handleTrustedIpc('app:updateState', () => appUpdate.state())
  handleTrustedIpc('app:checkUpdate', () => appUpdate.check())
  handleTrustedIpc('app:downloadUpdate', () => appUpdate.download())
  handleTrustedIpc('app:dismissUpdateNotice', () => appUpdate.dismissNotice())
  handleTrustedIpc('app:requestUpdate', event => {
    if (!appUpdate.state().readyVersion) throw new Error('请先下载并校验更新包')
    event.sender.send('manuscript:closeRequested', 'update')
  })
  handleTrustedIpc('app:hasRunningTasks', () => hasRunningChats())
  handleTrustedIpc('app:showWhenReady', event => {
    markWindowThemeReady(event.sender.id)
  })
}
