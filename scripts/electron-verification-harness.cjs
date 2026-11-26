const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { app, net, protocol } = require('electron')

/** Isolated Electron profile plus the packaged renderer scheme, shared by UI checks. */
function prepareVerificationSession(prefix = 'qings-verification-') {
  const sessionDataPath = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  app.setPath('userData', sessionDataPath)
  app.setPath('sessionData', sessionDataPath)
  app.commandLine.appendSwitch('disable-gpu')
  protocol.registerSchemesAsPrivileged([{
    scheme: 'qings',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  }])
  app.once('quit', () => {
    try {
      fs.rmSync(sessionDataPath, { recursive: true, force: true })
    } catch {
      // Windows may briefly retain cache handles after Electron has quit.
    }
  })
  return sessionDataPath
}

function serveRenderer(rendererEntry) {
  const rendererRoot = path.dirname(rendererEntry)
  protocol.handle('qings', async request => {
    try {
      const requestUrl = new URL(request.url)
      if (requestUrl.host !== 'app') return new Response('Not found', { status: 404 })
      const relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, '') || 'index.html'
      const targetPath = path.resolve(rendererRoot, relativePath)
      const relative = path.relative(rendererRoot, targetPath)
      if (relative.startsWith('..') || path.isAbsolute(relative)) return new Response('Not found', { status: 404 })
      return await net.fetch(pathToFileURL(targetPath).toString())
    } catch (error) {
      console.error('Protocol handler failed:', error)
      return new Response('Protocol handler failed', { status: 500 })
    }
  })
}

function waitForRenderer(window, timeoutMs = 15_000) {
  return Promise.race([
    window.webContents.executeJavaScript(`new Promise((resolve) => {
      const startedAt = Date.now();
      const poll = () => {
        const root = document.getElementById('root');
        if (root && root.childElementCount > 0 && document.querySelector('.cm-editor, .writing-workspace .writing-page')) {
          const firstEditorMs = Math.round(performance.now());
          setTimeout(() => resolve(firstEditorMs), 750);
          return;
        }
        if (Date.now() - startedAt >= ${timeoutMs}) {
          resolve();
          return;
        }
        setTimeout(poll, 50);
      };
      poll();
    })`, true),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Renderer smoke test timed out')), timeoutMs + 1_000))
  ])
}

async function assertRendererSecurity(window) {
  const rendererState = await window.webContents.executeJavaScript(`({
    bridgeAvailable: typeof window.electronAPI === 'object',
    bridgeMethodCount: Object.keys(window.electronAPI || {}).length,
    nodeRequireType: typeof window.require,
    nodeProcessType: typeof window.process,
    rootMounted: (document.getElementById('root')?.childElementCount || 0) > 0,
    writingMounted: Boolean(document.querySelector('.cm-editor, .writing-workspace .writing-page')),
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || ''
  })`, true)
  const preferences = window.webContents.getLastWebPreferences()
  const failures = []
  if (!rendererState.bridgeAvailable || rendererState.bridgeMethodCount === 0) failures.push('preload bridge unavailable')
  if (rendererState.nodeRequireType !== 'undefined') failures.push('window.require leaked into renderer')
  if (rendererState.nodeProcessType !== 'undefined') failures.push('window.process leaked into renderer')
  if (!rendererState.rootMounted) failures.push('React renderer did not mount')
  if (!rendererState.writingMounted) failures.push('Writing workspace did not mount')
  if (rendererState.csp.includes("script-src 'self' 'unsafe-inline'")) failures.push('inline scripts remain enabled')
  if (!rendererState.csp.includes("object-src 'none'")) failures.push('CSP object boundary missing')
  if (!preferences.sandbox) failures.push('renderer sandbox is disabled')
  if (!preferences.contextIsolation) failures.push('context isolation is disabled')
  if (preferences.nodeIntegration) failures.push('Node integration is enabled')
  if (failures.length > 0) throw new Error(failures.join('; '))
}

module.exports = { prepareVerificationSession, serveRenderer, waitForRenderer, assertRendererSecurity }
