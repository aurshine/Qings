const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { buildSync } = require('esbuild')
const { app, BrowserWindow } = require('electron')
const root = path.resolve(__dirname, '..')
const directory = fs.mkdtempSync(path.join(root, 'out/verification/app-update-ui-'))
app.setPath('userData', path.join(directory, 'profile'))
app.disableHardwareAcceleration()
buildSync({ stdin: { resolveDir: root, loader: 'tsx', contents: `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { useAppTheme } from './src/renderer/src/hooks/useAppTheme'
import AboutSection from './src/renderer/src/features/settings/AboutSection'
import { ToastProvider, useToast } from './src/renderer/src/utils/toastManager'
import { ToastContainer } from './src/renderer/src/components/ToastNotification'
import { UPDATE_RATE_LIMIT_MESSAGE } from './src/shared/app-update'
import { AppUpdateButton, AppUpdateNotice } from './src/renderer/src/features/settings/AppUpdateNotice'
window.requests = 0
window.opens = 0
window.railOpens = 0
window.mode = 'missing'
window.updateState = { supported: true, checked: false, availableVersion: null, downloadProgress: null, readyVersion: null, noticeVersion: null }
window.listeners = new Set()
window.emitUpdate = value => { window.updateState = value; window.listeners.forEach(listener => listener(value)); return value }
window.loggedErrors = []
window.electronAPI = {
  reportError: async (_area, detail) => { window.loggedErrors.push(detail) },
  clearCacheData: async project => {
    window.historyCleanups = (window.historyCleanups ?? 0) + 1
    window.cleanedProject = project
    await new Promise(resolve => { window.finishCleanup = resolve })
    if (window.cleanupError) throw new Error('快照校验失败')
    return window.cleanupRemoved === 0
      ? { removed: 0, removedHistories: 0, removedResources: 0 }
      : { removed: 12, removedHistories: 8, removedResources: 3 }
  },
  getAppUpdateState: async () => window.updateState,
  onAppUpdateState: listener => { window.listeners.add(listener); return () => window.listeners.delete(listener) },
  checkAppUpdate: async () => {
    if (window.mode === 'error' || window.mode === 'limited') {
      window.emitUpdate({ ...window.updateState, checked: false })
      const cause = window.mode === 'limited' ? UPDATE_RATE_LIMIT_MESSAGE : 'network error 403'
      throw new Error("Error invoking remote method 'app:checkUpdate': Error: " + cause)
    }
    return window.emitUpdate({ ...window.updateState, checked: true,
      availableVersion: window.mode === 'missing' ? null : '0.0.999',
      noticeVersion: window.mode === 'missing' ? null : '0.0.999' })
  },
  downloadAppUpdate: async () => {
    window.emitUpdate({ ...window.updateState, downloadProgress: 0 })
    const error = await new Promise(resolve => { window.finishCopy = resolve })
    const result = window.emitUpdate({ ...window.updateState, downloadProgress: null, readyVersion: error ? null : window.updateState.availableVersion })
    if (error) throw new Error(error)
    return result
  },
  requestAppUpdate: async () => { window.requests++ },
  dismissAppUpdateNotice: async () => window.emitUpdate({ ...window.updateState, noticeVersion: null }),
}
function Fixture() {
  const { toasts, dismissToast } = useToast()
  useAppTheme('ia-dark')
  const [project, setProject] = React.useState(null)
  const [showAbout, setShowAbout] = React.useState(true)
  window.setProject = setProject
  window.setShowAbout = setShowAbout
  return <main style={{ padding: 28 }}>{showAbout && <AboutSection settings={{}} onPatch={() => {}} rootPath={project} />}<textarea id="writing" aria-label="Writing fixture" /><AppUpdateButton onOpen={() => { window.railOpens++ }} /><AppUpdateNotice onOpen={() => { window.opens++ }} /><ToastContainer toasts={toasts} onDismiss={dismissToast} /></main>
}
createRoot(document.getElementById('root')).render(<ToastProvider><Fixture /></ToastProvider>)
` }, bundle: true, jsx: 'automatic', format: 'iife', outfile: path.join(directory, 'fixture.js'), define: { 'process.env.NODE_ENV': '"production"', __APP_VERSION__: JSON.stringify(require('../package.json').appVersion) } })
const css = fs.readdirSync(path.join(root, 'out/renderer/assets')).find(name => /^index-.*\.css$/.test(name))
fs.writeFileSync(path.join(directory, 'index.html'), `<html><head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(path.join(root, 'out/renderer/assets', css))}"></head><body><div id="root"></div><script src="fixture.js"></script></body></html>`)
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 650, height: 650, webPreferences: { sandbox: true, contextIsolation: true, offscreen: true } })
  window.webContents.on('console-message', (_event, _level, message) => console.log(message))
  const evaluate = source => window.webContents.executeJavaScript(source, true)
  const settle = () => evaluate('new Promise(resolve => setTimeout(resolve, 150))')
  try {
    await window.loadFile(path.join(directory, 'index.html'))
    await settle()
    assert.deepEqual(await evaluate('[...document.querySelectorAll("[role=group]")].map(group => ({ title: document.getElementById(group.getAttribute("aria-labelledby")).textContent, labels: [...group.querySelectorAll("h4")].map(node => node.textContent), icons: group.querySelectorAll("svg[aria-hidden=true]").length }))'), [
      { title: '创作页面', labels: ['文稿', '写作助手', '幕后企划', 'Skill 管理', '作品长期记忆', '排版'], icons: 6 },
      { title: '设置页面', labels: ['外观', 'AI', 'Token 用量'], icons: 3 },
    ])
    assert.equal(await evaluate('document.querySelector("[data-testid=app-version]").textContent'), require('../package.json').appVersion)
    assert.equal(await evaluate('[...document.querySelectorAll("button")].some(button => button.textContent.includes("更新应用 Skill"))'), false)
    await evaluate('document.querySelector("button").click()')
    await settle()
    assert.match(await evaluate('document.querySelector("[data-testid=app-update-panel]").textContent'), /暂无新版本/)
    assert.equal(await evaluate('document.querySelector("[role=alert]")'), null)
    assert.equal(await evaluate('document.querySelector("[aria-label=更新]")'), null)
    await evaluate('window.mode = "error"; document.querySelector("button").click()')
    await settle()
    assert.match(await evaluate('document.querySelector(".aw-toast[role=alert]").textContent'), /检查更新失败/)
    assert.equal(await evaluate('document.querySelector(".aw-toast[role=alert] .aw-toast-detail").textContent'), 'network error 403')
    assert.doesNotMatch(await evaluate('document.body.textContent'), /app:checkUpdate/)
    assert.match(await evaluate('window.loggedErrors[0]'), /network error 403/)
    assert.equal(await evaluate('document.querySelector("[data-testid=app-update-panel] [role=alert]")'), null)
    await evaluate('window.mode = "limited"; document.querySelector("button").click()')
    await settle()
    assert.match(await evaluate('document.querySelector(".aw-toast[role=alert]").textContent'), /达到 GitHub 访问上限/)
    await evaluate('document.getElementById("writing").focus(); window.mode = "available"; document.querySelector("button").click()')
    await settle()
    assert.equal(await evaluate('document.activeElement.id'), 'writing', 'Update notice stole writing focus')
    assert.equal(await evaluate('Boolean(document.querySelector("[data-testid=app-update-notice]"))'), true)
    await evaluate('document.querySelector("[aria-label=忽略此版本]").click()')
    await settle()
    assert.equal(await evaluate('document.querySelector("[data-testid=app-update-notice]")'), null)
    assert.equal(await evaluate('Boolean(document.querySelector("[aria-label=更新]"))'), true, 'Dismissing the notice must not hide the update entry')
    await evaluate('document.querySelector("[aria-label=更新]").click()')
    assert.equal(await evaluate('window.railOpens'), 1)
    const startDownload = () => evaluate('[...document.querySelectorAll("button")].find(button => button.textContent.startsWith("下载")).click()')
    const progress = 'document.querySelector("progress[aria-label=更新下载进度]")'
    await startDownload()
    await settle()
    assert.equal(await evaluate(progress + '.value'), 0)
    await evaluate('window.emitUpdate({ ...window.updateState, downloadProgress: 37 })')
    await settle()
    assert.equal(await evaluate(progress + '.value'), 37)
    assert.equal(await evaluate(progress + '.nextElementSibling.textContent'), '37%')
    await evaluate('document.querySelectorAll(".aw-toast button").forEach(button => button.click()); window.scrollTo(0, 0)')
    await settle()
    fs.writeFileSync(path.join(root, 'out/verification/app-update-progress.png'), (await window.webContents.capturePage()).toPNG())
    await evaluate('window.finishCopy("checksum mismatch")')
    await settle()
    assert.equal(await evaluate(progress), null)
    assert.match(await evaluate('document.querySelector(".aw-toast[role=alert]").textContent'), /下载更新失败/)
    await startDownload()
    await settle()
    assert.equal(await evaluate(progress + '.value'), 0)
    await evaluate('window.setShowAbout(false); window.emitUpdate({ ...window.updateState, downloadProgress: 100 })')
    await settle()
    await evaluate('window.setShowAbout(true)')
    await settle()
    assert.equal(await evaluate(progress + '.value'), 100)
    assert.equal(await evaluate('document.querySelector("button").disabled'), true)
    assert.equal(await evaluate('[...document.querySelectorAll("button")].some(button => button.textContent.includes("重启"))'), false)
    await evaluate('window.finishCopy()')
    await settle()
    assert.equal(await evaluate(progress), null)
    await evaluate('[...document.querySelectorAll("button")].find(button => button.textContent.includes("重启")).click()')
    await settle()
    assert.equal(await evaluate('window.requests'), 1)
    assert.equal(await evaluate('Boolean(document.querySelector("[aria-label=更新]"))'), true, 'Ready updates must remain accessible')
    await evaluate('window.emitUpdate({ ...window.updateState, readyVersion: null, availableVersion: null, noticeVersion: null })')
    await settle()
    assert.equal(await evaluate('document.querySelector("[aria-label=更新]")'), null)
    await evaluate('window.emitUpdate({ ...window.updateState, readyVersion: null, availableVersion: "0.0.1000", noticeVersion: "0.0.1000" })')
    await settle()
    await evaluate('[...document.querySelectorAll("button")].find(button => button.textContent === "查看更新").click()')
    await settle()
    assert.equal(await evaluate('window.opens'), 1)
    assert.equal(await evaluate('document.querySelector("[data-testid=app-update-notice]")'), null)
    await evaluate('window.emitUpdate({ ...window.updateState, noticeVersion: "0.0.1000" })')
    await settle()
    const cleanup = 'document.querySelector("[data-testid=project-cache-panel]")'
    const openCleanup = async () => { await evaluate(cleanup + '.querySelector("button").click()'); await settle() }
    const confirmCleanup = async () => {
      await openCleanup()
      await evaluate('[...document.querySelectorAll("[role=alertdialog] button")].find(button => button.textContent === "清理缓存数据").click()')
      await settle()
    }
    assert.equal(await evaluate(cleanup + '.querySelectorAll("button").length'), 1)
    assert.equal(await evaluate(cleanup + '.querySelector("button").textContent'), '清理缓存数据')
    assert.equal(await evaluate(cleanup + '.querySelector("button").disabled'), true)
    await evaluate('window.setProject("project-ref-one")')
    await settle()
    const description = cleanup + '.querySelector("h3 + p").innerText'
    assert.match(await evaluate(description), /历史 Diff、无用快照和未声明的文件与目录/)
    assert.match(await evaluate(description), /已声明的资源、聊天记录和恢复稿会保留/)
    await openCleanup()
    assert.match(await evaluate('document.querySelector("[role=alertdialog]").textContent'), /永久删除当前作品中未声明的文件和目录/)
    assert.equal(await evaluate('window.historyCleanups ?? 0'), 0)
    await evaluate('[...document.querySelectorAll("[role=alertdialog] button")].find(button => button.textContent === "取消").click()')
    await settle()
    assert.equal(await evaluate('window.historyCleanups ?? 0'), 0)
    await confirmCleanup()
    assert.equal(await evaluate('window.cleanedProject'), 'project-ref-one')
    assert.equal(await evaluate(cleanup + '.querySelector("button").disabled'), true)
    await evaluate('window.finishCleanup()')
    await settle()
    assert.match(await evaluate(cleanup + '.textContent'), /8 条历史改动、12 个快照和 3 项未声明资源/)
    await evaluate('window.cleanupRemoved = 0')
    await confirmCleanup()
    await evaluate('window.finishCleanup()')
    await settle()
    assert.match(await evaluate(cleanup + '.textContent'), /没有可清理的缓存数据/)
    await evaluate('window.cleanupError = true')
    await confirmCleanup()
    await evaluate('window.finishCleanup()')
    await settle()
    assert.equal(await evaluate(cleanup + '.querySelector("[role=alert]")'), null)
    assert.match(await evaluate('document.querySelector(".aw-toast[role=alert]").textContent'), /清理缓存数据失败/)
    assert.equal(await evaluate('document.querySelector(".aw-toast[role=alert] .aw-toast-detail").textContent'), '快照校验失败')
    await evaluate('window.cleanupError = false')
    await confirmCleanup()
    await evaluate('window.setProject("project-ref-two")')
    await settle()
    await evaluate('window.finishCleanup()')
    await settle()
    assert.doesNotMatch(await evaluate(cleanup + '.textContent'), /已清理|没有可清理|校验失败/)
    for (const width of [650, 380]) {
      window.setSize(width, 650)
      await settle()
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
      fs.writeFileSync(path.join(root, `out/verification/app-update-${width}.png`), (await window.webContents.capturePage()).toPNG())
    }
    console.log('Verified update UI and project cache cleanup: download progress, reopening settings, retry, project targeting and narrow layout. Screenshots: out/verification/app-update-*.png')
    window.destroy()
    app.quit()
  } catch (error) { console.error(error); window.destroy(); app.exit(1) }
}).catch(error => { console.error(error); app.exit(1) })
