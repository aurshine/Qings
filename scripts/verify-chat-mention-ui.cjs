const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow, protocol } = require('electron')
const esbuild = require('esbuild')

app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{ scheme: 'qings-test', privileges: { standard: true, secure: true } }])
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  window.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message) })
  try {
    const project = path.resolve(__dirname, '..')
    const bundle = await esbuild.build({
      absWorkingDir: project,
      stdin: { contents: "import { verifyChatMentionUi } from './scripts/fixtures/chat-mention-ui'; window.verifyChatMentionUi = verifyChatMentionUi;", resolveDir: project, loader: 'ts' },
      bundle: true, platform: 'browser', format: 'iife', write: false, jsx: 'automatic', loader: { '.css': 'empty' },
      define: { 'process.env.NODE_ENV': '"development"' },
    })
    protocol.handle('qings-test', () => new Response('<html><body><div id="root"></div></body></html>', { headers: { 'Content-Type': 'text/html' } }))
    await window.loadURL('qings-test://app/index.html')
    const assets = path.join(project, 'out/renderer/assets')
    const styleFile = fs.readdirSync(assets).find(name => /^index-.*\.css$/.test(name))
    if (!styleFile) throw new Error('Run npm run build before verifying mention UI')
    await window.webContents.insertCSS(fs.readFileSync(path.join(assets, styleFile), 'utf8'))
    const chatStyleFile = fs.readdirSync(assets).find(name => /^ChatDialog-.*\.css$/.test(name))
    if (chatStyleFile) await window.webContents.insertCSS(fs.readFileSync(path.join(assets, chatStyleFile), 'utf8'))
    await window.webContents.executeJavaScript(bundle.outputFiles[0].text)
    console.log(await window.webContents.executeJavaScript('window.verifyChatMentionUi()'))
    window.destroy(); app.quit()
  } catch (error) { console.error(error); window.destroy(); app.exit(1) }
}).catch(error => { console.error(error); app.exit(1) })
