import './desktop/installer-startup'
import { appUpdate } from './desktop/app-update'
import { app, BrowserWindow, dialog } from 'electron'
import path from 'path'
import { initPromptLoader } from './llm/prompt-loader'
import { initializeRuntimeConfiguration } from './llm/runtime/runtime-config'
import { initializeToolRegistryConfiguration } from './llm/registry/tool-registry'
import { configureProjectVfs } from './project/project-vfs'
import { claimSingleInstance, createWindow, registerRendererProtocol } from './desktop/window'
import { registerManuscriptHandlers } from './ipc/manuscripts'
import { registerFileHandlers } from './ipc/files'
import { registerSettingsHandlers } from './ipc/settings'
import { registerSketchHandlers } from './ipc/sketches'
import { registerSessionHandlers } from './ipc/sessions'
import { registerSkillHandlers } from './ipc/skills'
import { registerProjectHandlers } from './ipc/project'
import { registerChatHandlers } from './ipc/chat'
import { registerAppHandlers } from './ipc/app'
import { logError, logInfo } from './desktop/debug-log'

const AI_RESOURCES_DIR = 'ai'

if (!claimSingleInstance()) {
  app.quit()
} else {
  app.whenReady().then(async () => {
    logInfo('app.startup.begin', { packaged: app.isPackaged, platform: process.platform })
    try {
      registerRendererProtocol()
      const appRootPath = app.isPackaged
        ? process.resourcesPath
        : path.join(__dirname, '../..')
      initPromptLoader(appRootPath)
      const aiResourcesPath = app.isPackaged
        ? path.join(process.resourcesPath, AI_RESOURCES_DIR)
        : path.join(appRootPath, 'resources', AI_RESOURCES_DIR)
      initializeRuntimeConfiguration(aiResourcesPath)
      initializeToolRegistryConfiguration(aiResourcesPath)
      configureProjectVfs(aiResourcesPath)
      logInfo('app.startup.resourcesReady')
    } catch (error) {
      logError('app.startup', error)
      dialog.showErrorBox('AI 配置加载失败', error instanceof Error ? error.message : String(error))
      app.quit()
      return
    }

    registerAppHandlers()
    registerFileHandlers()
    registerManuscriptHandlers()
    registerSettingsHandlers()
    registerSketchHandlers()
    registerSessionHandlers()
    registerSkillHandlers()
    registerProjectHandlers()
    registerChatHandlers()

    createWindow()
    appUpdate.scheduleStartupCheck(state => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('app:updateStateChanged', state)
    })
    logInfo('app.window.created')

    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    logInfo('app.windows.closed')
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
