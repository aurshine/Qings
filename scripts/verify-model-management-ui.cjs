const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { app, BrowserWindow, protocol } = require('electron')
const esbuild = require('esbuild')

const fixtureData = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-model-ui-'))
app.setPath('userData', fixtureData)
app.setPath('sessionData', fixtureData)
app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{ scheme: 'qings-test', privileges: { standard: true, secure: true } }])
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1200, height: 850, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  window.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message) })
  try {
    const project = path.resolve(__dirname, '..')
    const bundle = await esbuild.build({
      absWorkingDir: project,
      stdin: { contents: "import { verifyModelCatalogPreload, verifyModelManagement, verifyPersistedChatModels, verifyUsageProviders } from './scripts/fixtures/model-management'; window.verifyModelCatalogPreload = verifyModelCatalogPreload; window.verifyModelManagement = verifyModelManagement; window.verifyPersistedChatModels = verifyPersistedChatModels; window.verifyUsageProviders = verifyUsageProviders;", resolveDir: project, loader: 'ts' },
      bundle: true, platform: 'browser', format: 'iife', write: false, jsx: 'automatic',
      loader: { '.css': 'empty' },
      plugins: [{ name: 'unused-diff-editor', setup(build) {
        build.onResolve({ filter: /^(monaco-editor|@monaco-editor\/react)(\/.*)?$/ }, () => ({ path: 'editor', namespace: 'fixture' }))
        build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export default () => null; export const DiffEditor = () => null; export const loader = { config() {} }; export const editor = { defineTheme() {} };' }))
      } }],
      define: { 'process.env.NODE_ENV': '"development"' },
    })
    const assets = path.join(project, 'out/renderer/assets')
    const css = fs.existsSync(assets) ? fs.readdirSync(assets).filter(name => name.endsWith('.css')).map(name => fs.readFileSync(path.join(assets, name), 'utf8')).join('\n') : ''
    protocol.handle('qings-test', () => new Response(`<!doctype html><html><head><style>${css}</style></head><body style="--aw-bg:#17191f;--aw-panel-bg:#20232b;--aw-border:#363b46;--aw-hover-bg:#303641;background:var(--aw-bg);color:#e1e5ec"><div id="root" style="height:100vh"></div></body></html>`, { headers: { 'Content-Type': 'text/html' } }))
    await window.loadURL('qings-test://app/index.html')
    await window.webContents.executeJavaScript(bundle.outputFiles[0].text)
    console.log(await window.webContents.executeJavaScript('window.verifyModelCatalogPreload()'))
    console.log(await window.webContents.executeJavaScript('window.verifyPersistedChatModels()'))
    console.log(await window.webContents.executeJavaScript('window.verifyUsageProviders()'))
    console.log(await window.webContents.executeJavaScript('window.verifyModelManagement()'))
    if (process.env.QINGS_VERIFY_SCREENSHOT) {
      const output = path.join(project, 'out/verification/chatgpt-settings.png')
      fs.mkdirSync(path.dirname(output), { recursive: true })
      fs.writeFileSync(output, (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
      await window.webContents.executeJavaScript(`(() => {
        document.querySelectorAll('.aw-toast-stack').forEach(node => { node.style.visibility = 'hidden' });
        const picker = document.querySelector('[role="combobox"][aria-label="ChatGPT 账号"]');
        picker.scrollIntoView({ block: 'center' }); picker.click();
      })()`)
      await window.webContents.executeJavaScript('new Promise(resolve => setTimeout(resolve, 100))')
      fs.writeFileSync(path.join(project, 'out/verification/chatgpt-account-menu.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
      await window.webContents.executeJavaScript(`document.querySelectorAll('.aw-toast-stack').forEach(node => { node.style.visibility = '' })`)
    }
    window.setSize(360, 850)
    await window.webContents.executeJavaScript('new Promise(resolve => setTimeout(resolve, 350))')
    const toastFits = await window.webContents.executeJavaScript(`(() => {
      const toast = document.querySelector('[role="alert"]');
      const rect = toast.getBoundingClientRect();
      const text = toast.querySelector('span');
      return rect.left >= 0 && rect.right <= innerWidth && text.scrollWidth <= text.clientWidth;
    })()`)
    if (!toastFits) throw new Error('Detailed toast escaped the narrow window')
    await window.webContents.executeJavaScript(`(() => {
      const picker = document.querySelector('[role="combobox"][aria-label="ChatGPT 账号"]');
      picker.scrollIntoView({ block: 'center' });
      if (picker.getAttribute('aria-expanded') !== 'true') picker.click();
    })()`)
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(resolve))')
    const accountsFit = await window.webContents.executeJavaScript(`(() => {
      const picker = document.querySelector('[role="combobox"][aria-label="ChatGPT 账号"]');
      const menu = document.getElementById(picker.getAttribute('aria-controls'));
      const rect = menu.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && menu.scrollWidth <= menu.clientWidth;
    })()`)
    if (!accountsFit) throw new Error('Account menu escaped the narrow window')
    if (process.env.QINGS_VERIFY_SCREENSHOT) {
      const output = path.join(project, 'out/verification/pi-model-management.png')
      fs.mkdirSync(path.dirname(output), { recursive: true })
      await window.webContents.executeJavaScript('new Promise(resolve => setTimeout(resolve, 300))')
      fs.writeFileSync(output, (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
      await window.webContents.executeJavaScript(`document.querySelectorAll('.aw-toast-stack').forEach(node => { node.style.visibility = 'hidden' })`)
      fs.writeFileSync(path.join(project, 'out/verification/chatgpt-account-menu-compact.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    }
    window.destroy()
    app.quit()
  } catch (error) {
    console.error(error)
    window.destroy()
    app.exit(1)
  }
}).catch(error => { console.error(error); app.exit(1) })
