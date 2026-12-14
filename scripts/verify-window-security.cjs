const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, ipcMain } = require('electron')
const { prepareVerificationSession, serveRenderer, waitForRenderer, assertRendererSecurity } = require('./electron-verification-harness.cjs')

const projectRoot = path.resolve(__dirname, '..')
const rendererEntry = path.join(projectRoot, 'out', 'renderer', 'index.html')
const preloadEntry = path.join(projectRoot, 'out', 'preload', 'index.js')
const sessionDataPath = prepareVerificationSession('qings-window-security-')

app.whenReady().then(async () => {
  ipcMain.handle('app:showWhenReady', () => undefined)
  ipcMain.handle('project:getLastPath', () => null)
  ipcMain.handle('project:setCurrentPath', () => undefined)
  ipcMain.handle('app:updateState', () => ({ supported: false, checked: false, availableVersion: null, downloadProgress: null, readyVersion: null }))
  serveRenderer(rendererEntry)

  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: preloadEntry,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      offscreen: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  })

  try {
    await window.loadURL('qings://app/index.html')
    await waitForRenderer(window)
    await assertRendererSecurity(window)

    const previewPath = path.join(projectRoot, 'out', 'verification', 'renderer.png')
    fs.mkdirSync(path.dirname(previewPath), { recursive: true })
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    fs.writeFileSync(previewPath, (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    console.log(`Electron ${process.versions.electron}; sandboxed renderer, isolated preload bridge, CSP and React mount OK.`)
    window.destroy()
    app.quit()
  } catch (error) {
    console.error(error instanceof Error ? error.stack : error)
    window.destroy()
    app.exit(1)
  }
}).catch((error) => {
  console.error(error instanceof Error ? error.stack : error)
  app.exit(1)
})
