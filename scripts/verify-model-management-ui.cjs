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
  const window = new BrowserWindow({
    show: false, width: 1200, height: 850,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#888888', height: 32 },
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true },
  })
  window.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message) })
  try {
    const project = path.resolve(__dirname, '..')
    const bundle = await esbuild.build({
      absWorkingDir: project,
      stdin: { contents: "import * as fixtures from './scripts/fixtures/model-management'; Object.assign(window, fixtures);", resolveDir: project, loader: 'ts' },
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
    const verifyDetailsLayout = async compact => {
      const bounds = await window.webContents.executeJavaScript(`(() => {
        const overlay = navigator.windowControlsOverlay;
        const surface = document.querySelector('.aw-ai-service-detail');
        const directory = document.querySelector('.aw-ai-service-directory');
        const settings = surface.closest('.aw-settings-content');
        settings.scrollTop = 0;
        return { titleBottom: overlay?.getTitlebarAreaRect().bottom ?? 0,
          detailsTop: surface.getBoundingClientRect().top, detailsLeft: surface.getBoundingClientRect().left,
          detailsRight: surface.getBoundingClientRect().right, settingsRight: settings.getBoundingClientRect().right,
          directoryVisible: directory.getClientRects().length > 0, directoryRight: directory.getBoundingClientRect().right };
      })()`)
      if (process.platform === 'win32' && bounds.titleBottom <= 0) throw new Error('Electron did not expose the Windows titlebar overlay')
      if (bounds.detailsTop < bounds.titleBottom || bounds.detailsRight > bounds.settingsRight + 1 ||
          bounds.directoryVisible === compact || (!compact && bounds.directoryRight > bounds.detailsLeft)) {
        throw new Error(`Provider details do not fit the settings area: ${JSON.stringify(bounds)}`)
      }
    }
    if (process.env.QINGS_VERIFY_SCREENSHOT) {
      const output = path.join(project, 'out/verification')
      fs.mkdirSync(output, { recursive: true })
      await window.webContents.executeJavaScript('window.unmountPreview = window.mountModelSettingsPreview(); true')
      await window.webContents.executeJavaScript('new Promise(resolve => setTimeout(resolve, 250))')
      const capture = async name => fs.writeFileSync(path.join(output, name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
      await capture('ai-settings-model-services.png')
      window.setSize(1200, 1040)
      await window.webContents.executeJavaScript(`document.querySelector('[aria-label="配置 Qwen4"]').click(); new Promise(resolve => setTimeout(resolve, 250))`)
      await capture('ai-settings-model-editor.png')
      window.setSize(1200, 850)
      await window.webContents.executeJavaScript(`[...document.querySelectorAll('.aw-ai-tabs button')].find(button => button.textContent === '辅助模型').click(); new Promise(resolve => setTimeout(resolve, 250))`)
      await capture('ai-settings-auxiliary-models.png')
      await window.webContents.executeJavaScript(`[...document.querySelectorAll('.aw-ai-tabs button')].find(button => button.textContent === '自主记忆').click(); new Promise(resolve => setTimeout(resolve, 250))`)
      await capture('ai-settings-memory.png')
      await window.webContents.executeJavaScript('window.unmountPreview()')
      window.setSize(1200, 980)
      for (const [theme, name] of [['wisteria-cloud', 'wisteria'], ['velvet-plum', 'dark']]) {
        await window.webContents.executeJavaScript(`window.unmountPreview = window.mountModelSettingsPreview(${JSON.stringify(theme)}, true); new Promise(resolve => setTimeout(resolve, 180))`)
        await window.webContents.executeJavaScript(`document.querySelector('[aria-label="配置 Qwen4"]').click(); new Promise(resolve => setTimeout(resolve, 250))`)
        await capture(`ai-settings-model-editor-${name}.png`)
        await window.webContents.executeJavaScript(`[...document.querySelectorAll('.aw-ai-tabs button')].find(button => button.textContent === '自主记忆').click(); new Promise(resolve => setTimeout(resolve, 200))`)
        const point = await window.webContents.executeJavaScript(`(() => {
          const rect = document.querySelector('.aw-memory-settings .aw-settings-switch').getBoundingClientRect()
          return { x: Math.round(rect.left + 5), y: Math.round(rect.top + rect.height / 2) }
        })()`)
        window.webContents.sendInputEvent({ type: 'mouseMove', ...point })
        await new Promise(resolve => setTimeout(resolve, 250))
        await capture(`ai-settings-memory-${name}.png`)
        await window.webContents.executeJavaScript('window.unmountPreview()')
      }
      window.setSize(1200, 850)
    }
    console.log(await window.webContents.executeJavaScript('window.verifyModelCatalogPreload()'))
    console.log(await window.webContents.executeJavaScript('window.verifyPersistedChatModels()'))
    console.log(await window.webContents.executeJavaScript('window.verifyUsageProviders()'))
    console.log(await window.webContents.executeJavaScript('window.verifyModelManagement()'))
    await verifyDetailsLayout(false)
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
    await verifyDetailsLayout(true)
    const toastFits = await window.webContents.executeJavaScript(`(() => {
      const toast = document.querySelector('[role="alert"]');
      const rect = toast.getBoundingClientRect();
      const text = toast.querySelector('.aw-toast-message');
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
    const returned = await window.webContents.executeJavaScript(`(async () => {
      document.querySelector('.aw-ai-back').click();
      await new Promise(resolve => requestAnimationFrame(resolve));
      return document.querySelector('.aw-ai-service-detail').getClientRects().length === 0 && document.querySelector('.aw-ai-service-directory').getClientRects().length > 0 &&
        document.activeElement.getAttribute('aria-label') === '添加服务商';
    })()`)
    if (!returned) throw new Error('Returning from compact provider details did not restore the directory and its focus')
    const editorFits = await window.webContents.executeJavaScript(`(async () => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const click = label => [...document.querySelectorAll('.aw-ai-service-detail button')].find(button => button.textContent === label).click();
      const openGoogle = async () => { document.querySelector('[aria-label="配置服务商 Google"]').click(); await frame(); };
      await openGoogle(); click('连接'); await frame(); click('读取'); await frame();
      if (document.querySelector('.aw-key-input input').type !== 'text') throw new Error('Compact credential preview did not reveal the fixture key');
      document.querySelector('.aw-ai-back').click(); await frame();
      if (document.querySelector('.aw-key-input input')) throw new Error('Returning to the services list kept the key editor mounted');
      await openGoogle(); click('添加模型'); await frame();
      document.querySelector('.aw-ai-editor summary').click();
      await frame();
      const settings = document.querySelector('.aw-settings-content');
      const editor = document.querySelector('.aw-ai-editor');
      const bounds = editor.getBoundingClientRect();
      const picker = editor.querySelector('[aria-label="模型 API 类型"]');
      picker.click(); await frame();
      const menu = document.getElementById(picker.getAttribute('aria-controls'));
      const menuBounds = menu.closest('.aw-select-popup').getBoundingClientRect();
      const menuFits = menuBounds.left >= 0 && menuBounds.right <= innerWidth && menu.scrollWidth <= menu.clientWidth;
      picker.click(); await frame();
      return menuFits && settings.scrollWidth <= settings.clientWidth && [...editor.querySelectorAll('input, select, button')].every(node => {
        const field = node.getBoundingClientRect();
        return field.left >= bounds.left && field.right <= bounds.right;
      });
    })()`)
    if (!editorFits) throw new Error('Custom model settings overflowed the compact workspace')
    if (process.env.QINGS_VERIFY_SCREENSHOT) {
      const output = path.join(project, 'out/verification/ai-settings-model-editor-compact.png')
      await window.webContents.executeJavaScript(`document.body.removeAttribute('style');
        document.querySelectorAll('.aw-toast-stack').forEach(node => { node.style.visibility = 'hidden' });
        document.querySelector('.aw-settings-content').scrollTop = 0; new Promise(resolve => setTimeout(resolve, 200))`)
      fs.writeFileSync(output, (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    }
    window.destroy()
    app.quit()
  } catch (error) {
    console.error(error)
    window.destroy()
    app.exit(1)
  }
}).catch(error => { console.error(error); app.exit(1) })
