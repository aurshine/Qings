const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { buildSync } = require('esbuild')
const { app, BrowserWindow } = require('electron')
const root = path.resolve(__dirname, '..')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-window-close-ui-'))
app.setPath('userData', temporary)
app.setPath('sessionData', temporary)
app.disableHardwareAcceleration()

const source = `
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useAppTheme } from './src/renderer/src/hooks/useAppTheme'
import { appThemes } from './src/renderer/src/themes/appThemes'
import { useWorkspaceClose } from './src/renderer/src/workbench/useWorkspaceClose'
import { WorkspaceCloseDialog } from './src/renderer/src/workbench/WorkspaceCloseDialog'
import { Button } from './src/renderer/src/components/ui/controls'
window.running = true
window.completed = 0
window.themeIds = appThemes.map(theme => theme.id)
window.electronAPI = {
  hasRunningTasks: async () => window.running,
  onCloseRequested: callback => { window.requestClose = callback; return () => { window.requestClose = null } },
  completeClose: async () => { window.completed++ },
}
function Fixture() {
  const [theme, setTheme] = useState('ia-dark')
  window.changeTheme = setTheme
  useAppTheme(theme)
  const confirmation = useWorkspaceClose(() => false, () => {})
  return <main style={{ height: '100vh', background: 'var(--aw-bg)', color: 'var(--aw-fg)', padding: 32 }}>
    <h1 style={{ marginBottom: 24 }}>Qings</h1>
    <Button id="exit" variant="secondary" onClick={() => window.requestClose()}>退出 Qings</Button>
    <WorkspaceCloseDialog {...confirmation} />
  </main>
}
createRoot(document.getElementById('root')).render(<Fixture />)
`
buildSync({ stdin: { contents: source, resolveDir: root, loader: 'tsx' }, bundle: true, platform: 'browser', format: 'iife', outfile: path.join(temporary, 'fixture.js'), define: { 'process.env.NODE_ENV': '"production"' } })
const styleFile = fs.readdirSync(path.join(root, 'out/renderer/assets')).find(name => /^index-.*\.css$/.test(name))
assert.ok(styleFile, 'Build before verifying the close dialog')
fs.writeFileSync(path.join(temporary, 'index.html'), `<html><head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(path.join(root, 'out/renderer/assets', styleFile))}"></head><body><div id="root"></div><script src="fixture.js"></script></body></html>`)

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  const evaluate = source => window.webContents.executeJavaScript(source, true)
  const settle = () => evaluate('new Promise(resolve => setTimeout(resolve, 120))')
  const key = async keyCode => {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode })
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode })
    await settle()
  }
  const output = path.join(root, 'out/verification')
  fs.mkdirSync(output, { recursive: true })
  try {
    await window.loadFile(path.join(temporary, 'index.html'))
    await settle()
    const themes = await evaluate('window.themeIds')
    const backgrounds = new Set()
    for (const theme of themes) {
      await evaluate(`window.changeTheme(${JSON.stringify(theme)})`)
      await settle()
      await evaluate("document.getElementById('exit').focus(); document.getElementById('exit').click()")
      await settle()
      const state = await evaluate(`(() => {
        const dialog = document.querySelector('[role="alertdialog"]'), rect = dialog.getBoundingClientRect()
        return { count: document.querySelectorAll('[role="alertdialog"]').length, focus: document.activeElement.textContent,
          buttons: [...dialog.querySelectorAll('button')].map(button => button.textContent),
          title: document.getElementById(dialog.getAttribute('aria-labelledby')).textContent,
          background: getComputedStyle(dialog).backgroundColor, fits: rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight }
      })()`)
      assert.equal(state.count, 1)
      assert.equal(state.focus, '取消退出')
      assert.deepEqual(state.buttons, ['取消退出', '停止任务并退出'])
      assert.equal(state.title, '还有任务正在运行')
      assert.equal(state.fits, true)
      backgrounds.add(state.background)
      await evaluate('window.requestClose(); window.requestClose()')
      await settle()
      assert.equal(await evaluate("document.querySelectorAll('[role=alertdialog]').length"), 1)
      if (['ia-dark', 'ia-light'].includes(theme)) {
        const bounds = await evaluate("(() => { const rect = document.querySelector('.aw-dialog').getBoundingClientRect(); return { x: Math.floor(rect.x - 24), y: Math.floor(rect.y - 24), width: Math.ceil(rect.width + 48), height: Math.ceil(rect.height + 48) } })()")
        fs.writeFileSync(path.join(output, `window-close-${theme}.png`), (await window.webContents.capturePage(bounds, { stayHidden: true, stayAwake: true })).toPNG())
      }
      await key('Escape')
      assert.equal(await evaluate("document.querySelector('[role=alertdialog]') === null && window.completed === 0"), true)
      assert.equal(await evaluate('document.activeElement.id'), 'exit', 'Dismissal must restore focus')
    }
    assert.ok(backgrounds.size > 1, 'Dialog ignored the current theme')
    window.setSize(360, 620)
    await evaluate("document.getElementById('exit').click()")
    await settle()
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('.aw-dialog').scrollWidth <= document.querySelector('.aw-dialog').clientWidth"), true)
    fs.writeFileSync(path.join(output, 'window-close-narrow.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    await key('Tab')
    assert.equal(await evaluate('document.activeElement.textContent'), '停止任务并退出')
    await key('Tab')
    assert.equal(await evaluate('document.activeElement.textContent'), '取消退出')
    await key('Enter')
    assert.equal(await evaluate('window.completed'), 0, 'Default Enter must cancel exit')
    await evaluate("document.getElementById('exit').click()")
    await settle()
    await evaluate("document.querySelector('[data-variant=danger]').click()")
    await settle()
    assert.equal(await evaluate('window.completed'), 1)
    console.log(`Verified the production close dialog in ${themes.length} themes and a narrow window: themed surfaces, default cancel, Escape/Enter, focus trap/return, duplicate suppression and confirmed exit. Screenshots: out/verification/window-close-*.png`)
    window.destroy()
    app.quit()
  } catch (error) {
    console.error(error)
    window.destroy()
    app.exit(1)
  }
}).catch(error => { console.error(error); app.exit(1) })
