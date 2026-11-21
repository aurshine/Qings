import { app, BrowserWindow, ipcMain, shell, nativeImage, net, protocol, type IpcMainInvokeEvent } from 'electron'
import path from 'path'
import fs from 'fs'
import { pathToFileURL } from 'url'
import { is } from '@electron-toolkit/utils'
import { logError, logInfo, logWarn } from './debug-log'
import { isPathInside } from './path-containment'

const RENDERER_PROTOCOL = 'qings'
const RENDERER_HOST = 'app'

protocol.registerSchemesAsPrivileged([{
  scheme: RENDERER_PROTOCOL,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
  },
}])

const approvedClose = new Set<number>()

export function completeWindowClose(senderId: number): void {
  const window = BrowserWindow.getAllWindows().find(item => item.webContents.id === senderId)
  if (window) { approvedClose.add(senderId); window.close() }
}

const trustedRendererWebContents = new Set<number>()
const showAfterThemeReady = new Map<number, () => void>()
const activateWindow = new Map<number, () => void>()

/** Acquire ownership before startup can open projects or register handlers. */
export function claimSingleInstance(): boolean {
  if (!app.requestSingleInstanceLock()) return false
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows().find(item => !item.isDestroyed())
    if (window) activateWindow.get(window.webContents.id)?.()
    // During early startup the first window will be created and shown normally.
  })
  return true
}

export function markWindowThemeReady(senderId: number): void {
  showAfterThemeReady.get(senderId)?.()
}

function getRendererUrl(): string {
  return is.dev && process.env['ELECTRON_RENDERER_URL']
    ? process.env['ELECTRON_RENDERER_URL']
    : `${RENDERER_PROTOCOL}://${RENDERER_HOST}/index.html`
}

function isTrustedRendererUrl(targetUrl: string): boolean {
  try {
    const target = new URL(targetUrl)
    const trusted = new URL(getRendererUrl())
    return trusted.protocol === `${RENDERER_PROTOCOL}:`
      ? target.protocol === trusted.protocol && target.host === trusted.host
      : target.origin === trusted.origin
  } catch {
    return false
  }
}

export function registerRendererProtocol(): void {
  const rendererRoot = path.resolve(__dirname, '../renderer')
  protocol.handle(RENDERER_PROTOCOL, (request) => {
    try {
      const requestUrl = new URL(request.url)
      if (requestUrl.host !== RENDERER_HOST) return new Response('Not found', { status: 404 })

      const relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, '') || 'index.html'
      if (relativePath.includes('\0')) return new Response('Bad request', { status: 400 })

      const targetPath = path.resolve(rendererRoot, relativePath)
      if (!isPathInside(rendererRoot, targetPath) || !fs.existsSync(targetPath)) {
        return new Response('Not found', { status: 404 })
      }
      return net.fetch(pathToFileURL(targetPath).toString())
    } catch {
      return new Response('Bad request', { status: 400 })
    }
  })
}

type TrustedIpcHandler = (event: IpcMainInvokeEvent, ...args: any[]) => any

export function handleTrustedIpc(channel: string, handler: TrustedIpcHandler): void {
  ipcMain.handle(channel, (event, ...args) => {
    const isMainFrame = event.senderFrame !== null && event.senderFrame === event.sender.mainFrame
    if (!trustedRendererWebContents.has(event.sender.id) || !isMainFrame || !isTrustedRendererUrl(event.senderFrame.url)) {
      throw new Error(`拒绝来自未授权渲染上下文的 IPC 调用：${channel}`)
    }
    return handler(event, ...args)
  })
}

export function createWindow(): void {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'build/qings.png')
    : path.join(__dirname, '../../build/qings.png')
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#888888', height: 32 },
    icon: nativeImage.createFromPath(iconPath),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false
    }
  })

  let rendererReady = false
  mainWindow.webContents.on('did-finish-load', () => {
    rendererReady = true
    logInfo('app.renderer.loaded', { windowId: mainWindow.id })
  })
  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    logError('app.renderer.load', new Error(description), { windowId: mainWindow.id, code })
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    rendererReady = false
    logWarn('app.renderer.gone', { windowId: mainWindow.id, reason: details.reason, exitCode: details.exitCode })
  })
  mainWindow.on('close', event => {
    if (rendererReady && !approvedClose.has(mainWindow.webContents.id)) {
      event.preventDefault()
      mainWindow.webContents.send('manuscript:closeRequested')
    }
  })

  const rendererUrl = getRendererUrl()
  const webContentsId = mainWindow.webContents.id
  let paintReady = false
  let themeReady = false
  let activationRequested = false
  const showIfReady = () => {
    if (paintReady && themeReady && !mainWindow.isDestroyed()) {
      if (activationRequested && mainWindow.isMinimized()) mainWindow.restore()
      if (!mainWindow.isVisible()) {
        mainWindow.show()
        logInfo('app.window.shown', { windowId: mainWindow.id })
      }
      if (activationRequested) { mainWindow.focus(); activationRequested = false }
    }
  }
  activateWindow.set(webContentsId, () => { activationRequested = true; showIfReady() })
  mainWindow.once('ready-to-show', () => { paintReady = true; showIfReady() })
  showAfterThemeReady.set(webContentsId, () => { themeReady = true; showIfReady() })
  trustedRendererWebContents.add(webContentsId)
  mainWindow.webContents.once('destroyed', () => {
    trustedRendererWebContents.delete(webContentsId)
    showAfterThemeReady.delete(webContentsId)
    activateWindow.delete(webContentsId)
    approvedClose.delete(webContentsId)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url)
      if (target.protocol === 'https:' || target.protocol === 'http:') {
        void shell.openExternal(target.toString())
      }
    } catch {
      // Malformed and non-web URLs stay inside the denied window-open boundary.
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedRendererUrl(targetUrl)) event.preventDefault()
  })

  void mainWindow.loadURL(rendererUrl)
}
