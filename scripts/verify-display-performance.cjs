const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { app, BrowserWindow } = require('electron')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-display-performance-'))
app.setPath('userData', temporary); app.setPath('sessionData', temporary)
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1000, height: 850, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  try {
    const { build } = await import('vite')
    await build({ configFile: false, esbuild: { jsx: 'automatic' }, root: path.resolve(__dirname, '..'), base: './', logLevel: 'error', build: { outDir: 'out/display-performance-verification', rollupOptions: { input: 'scripts/fixtures/display-performance.html' } } })
    await window.loadFile(path.resolve(__dirname, '../out/display-performance-verification/scripts/fixtures/display-performance.html'))
    const assets = path.resolve(__dirname, '../out/renderer/assets')
    const stylesheet = fs.readdirSync(assets).find(file => /^index-.*\.css$/.test(file))
    await window.webContents.insertCSS(fs.readFileSync(path.join(assets, stylesheet), 'utf8'))
    const report = await window.webContents.executeJavaScript('window.verifyDisplayPerformance()')
    await window.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))')
    const output = path.resolve(__dirname, '../out/verification')
    fs.mkdirSync(output, { recursive: true })
    const previewBounds = await window.webContents.executeJavaScript(`(() => {
      const panel = document.querySelector('#workbench-companion').getBoundingClientRect()
      const lastRow = document.querySelector('.backstage-reader-row:last-child').getBoundingClientRect()
      return {
        x: Math.floor(panel.left), y: Math.floor(panel.top),
        width: Math.ceil(panel.width), height: Math.ceil(lastRow.bottom - panel.top) + 8,
      }
    })()`)
    const preview = await window.webContents.capturePage(previewBounds, { stayHidden: true, stayAwake: true })
    fs.writeFileSync(path.join(output, 'display-backstage-sidebar.png'), preview.toPNG())
    console.log(JSON.stringify({ device: os.cpus()[0].model, memoryMiB: Math.round(os.totalmem() / 2 ** 20), ...report }))
    window.destroy(); app.quit()
  } catch (error) { console.error(error); window.destroy(); app.exit(1) }
})
