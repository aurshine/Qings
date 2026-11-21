const path = require('node:path')
const { app, BrowserWindow, protocol } = require('electron')
const esbuild = require('esbuild')

app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{ scheme: 'qings-test', privileges: { standard: true, secure: true } }])
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  try {
    const bundle = await esbuild.build({
      absWorkingDir: path.resolve(__dirname, '..'),
      stdin: { contents: "import { verifyChatLifecycle } from './scripts/fixtures/chat-lifecycle'; window.verifyChatLifecycle = verifyChatLifecycle;", resolveDir: path.resolve(__dirname, '..'), loader: 'ts' },
      bundle: true, platform: 'browser', format: 'iife', write: false,
      // This fixture exercises lifecycle/tool/error DOM, not Markdown font styling.
      loader: { '.css': 'empty' },
      define: { 'process.env.NODE_ENV': '"development"' },
    })
    protocol.handle('qings-test', () => new Response('<html><body><div id="root"></div></body></html>', { headers: { 'Content-Type': 'text/html' } }))
    await window.loadURL('qings-test://app/index.html')
    await window.webContents.executeJavaScript(bundle.outputFiles[0].text)
    console.log(await window.webContents.executeJavaScript('window.verifyChatLifecycle()'))
    window.destroy()
    app.quit()
  } catch (error) {
    console.error(error)
    window.destroy()
    app.exit(1)
  }
}).catch(error => { console.error(error); app.exit(1) })
