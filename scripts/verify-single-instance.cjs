const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { app, BrowserWindow, dialog } = require('electron')

const secondary = process.argv.includes('--secondary')
const profile = secondary ? process.argv.at(-1) : fs.mkdtempSync(path.join(os.tmpdir(), 'qings-single-instance-'))
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.commandLine.appendSwitch('disable-gpu')
delete process.env.ELECTRON_RENDERER_URL
const children = new Set()
let signals = 0
let finished = false
let earlyLaunches
app.on('second-instance', () => { signals++ })
dialog.showErrorBox = (title, message) => finish(new Error(`${title}: ${message}`))

function finish(error) {
  if (finished) return
  finished = true
  for (const child of children) child.kill()
  if (error) console.error(error)
  else console.log('Verified rapid duplicate launches exit without windows, startup display gating, and minimized window restoration using the built application.')
  app.exit(error ? 1 : 0)
}
function launch() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [__filename, '--secondary', profile], { windowsHide: true, stdio: 'ignore' })
    children.add(child)
    child.once('error', reject)
    child.once('exit', code => {
      children.delete(child)
      code === 0 ? resolve() : reject(new Error(`Duplicate instance exited with ${code}`))
    })
  })
}
async function waitUntil(check) {
  const deadline = Date.now() + 10000
  while (!check()) {
    assert(Date.now() < deadline, 'Window activation timed out')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

app.on('browser-window-created', (_event, window) => {
  fs.appendFileSync(path.join(profile, 'windows.txt'), `${process.pid}\n`)
  if (secondary) return
  window.once('show', async () => {
    try {
      await earlyLaunches
      await waitUntil(() => signals === 2)
      assert.equal(BrowserWindow.getAllWindows().length, 1)
      window.minimize()
      await waitUntil(() => window.isMinimized())
      await Promise.all([launch(), launch(), launch()])
      await waitUntil(() => signals === 5 && !window.isMinimized() && window.isVisible())
      assert.equal(BrowserWindow.getAllWindows().length, 1)
      assert.deepEqual(fs.readFileSync(path.join(profile, 'windows.txt'), 'utf8').trim().split('\n'), [String(process.pid)], 'Only the primary process may create a window')
      finish()
    } catch (error) { finish(error) }
  })
})
if (!secondary) {
  app.once('ready', () => { earlyLaunches = Promise.all([launch(), launch()]); earlyLaunches.catch(finish) })
  setTimeout(() => finish(new Error('Single-instance verification timed out')), 35000)
  process.on('uncaughtException', finish)
  process.on('unhandledRejection', finish)
  app.once('quit', () => {
    try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* Windows can retain cache handles. */ }
  })
}
import(pathToFileURL(path.resolve(__dirname, '../out/main/index.mjs')).href).catch(finish)
