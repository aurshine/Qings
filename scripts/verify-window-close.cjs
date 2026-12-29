const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const Module = require('node:module')
require('./register-typescript.cjs')

const windows = [], events = [], toasts = [], handlers = new Map()
let running = true, chatGate = Promise.resolve(), queryFailure = false, saveFailure = false
let cleanup, confirmation, visible = false, prompts = 0
let completeReason, updateFailure = false
class TestWindow extends EventEmitter {
  constructor() {
    super()
    this.webContents = new EventEmitter()
    this.webContents.id = windows.length + 1
    this.webContents.mainFrame = { url: 'qings://app/index.html' }
    this.webContents.setWindowOpenHandler = () => {}
    this.webContents.send = (channel, ...args) => this.webContents.emit(channel, ...args)
    windows.push(this)
  }
  loadURL() { return Promise.resolve() }
  isDestroyed() { return Boolean(this.destroyed) }
  destroy() { this.destroyed = true; this.webContents.emit('destroyed') }
  close() {
    let prevented = false
    this.emit('close', { preventDefault: () => { prevented = true } })
    if (!prevented) this.destroy()
    return prevented
  }
}
TestWindow.getAllWindows = () => windows.filter(window => !window.isDestroyed())
const originalLoad = Module._load
let desktop, useWorkspaceClose
try {
  Module._load = function (request, ...args) {
    if (request === 'electron') return {
      app: { isPackaged: false }, BrowserWindow: TestWindow,
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      nativeImage: { createFromPath: () => ({}) },
      protocol: { registerSchemesAsPrivileged: () => {} },
    }
    if (request === '@electron-toolkit/utils') return { is: { dev: false } }
    if (request === '../project/project-lifecycle') return { drainProjectResources: async () => events.push('drain') }
    if (request === '../desktop/app-update') return { appUpdate: {
      state: () => ({ readyVersion: 'fixture' }),
      apply() {
        events.push('apply')
        if (updateFailure) throw new Error('simulated updater launch failure')
      },
    } }
    if (request === '../desktop/debug-log' || request === './debug-log') return { logInfo() {}, logWarn() {}, logError() {} }
    if (request === '../llm/conversation') return { hasRunningChats: () => running, cancelAllBackgroundMemory: async () => events.push('cancel-memory') }
    if (request === 'react') return {
      useEffect: effect => { cleanup = effect() },
      useRef: current => ({ current }),
      useState: initial => [initial, value => { visible = value; if (value) prompts++ }],
    }
    if (request === '../hooks/editor-input') return { settleEditorInputs: async () => { events.push('inputs') } }
    if (request === '../features/chat/lifecycle') return { flushChatOperations: async () => { events.push('chat'); await chatGate } }
    if (request === '../hooks/useRecoverableSave') return { flushEditorSaves: async () => {
      events.push('documents')
      if (saveFailure) throw new Error('simulated save failure')
    } }
    if (request === '../hooks/project-ui-state') return { flushProjectUIStates: async () => { events.push('config') } }
    if (request === '../utils/toastManager') return { showToast: (...args) => toasts.push(args), showError: (...args) => toasts.push(['error', ...args]) }
    return originalLoad.call(this, request, ...args)
  }
  desktop = require('../src/main/desktop/window.ts')
  require('../src/main/ipc/app.ts').registerAppHandlers()
  ;({ useWorkspaceClose } = require('../src/renderer/src/workbench/useWorkspaceClose.ts'))
} finally { Module._load = originalLoad }

function invoke(window, channel, ...args) {
  return handlers.get(channel)({ sender: window.webContents, senderFrame: window.webContents.mainFrame }, ...args)
}

function mountWorkspace() {
  cleanup?.()
  events.length = 0
  desktop.createWindow()
  const window = windows.at(-1)
  window.webContents.emit('did-finish-load')
  globalThis.window = { electronAPI: {
    onCloseRequested: callback => {
      window.webContents.on('app:closeRequested', callback)
      return () => window.webContents.off('app:closeRequested', callback)
    },
    hasRunningTasks: async () => {
      if (queryFailure) throw new Error('simulated query failure')
      return invoke(window, 'app:hasRunningTasks')
    },
    completeClose: async reason => {
      completeReason = reason
      events.push('complete')
      await invoke(window, 'app:completeClose', reason)
    },
  } }
  confirmation = useWorkspaceClose(() => false, value => events.push('lock:' + value))
  return window
}
const tick = () => new Promise(resolve => setImmediate(resolve))
async function main() {
  const window = mountWorkspace()
  await assert.rejects(invoke(window, 'app:completeClose', 'invalid'), /关闭请求无效/)
  assert.equal(window.close(), true)
  await tick()
  assert.equal(visible, true)
  assert.equal(prompts, 1, 'Running tasks must prompt before shutdown starts')
  assert.deepEqual(events, [], 'Opening the prompt must not stop a task or modify editor inputs')
  window.close()
  await tick()
  assert.equal(prompts, 1, 'Repeated close requests opened duplicate dialogs')
  confirmation.onCancel()
  await tick()
  assert.equal(visible, false)
  assert.deepEqual(events, [], 'Cancelling exit started shutdown or unlocked an unrelated operation')
  assert.equal(running, true)
  window.close()
  await tick()
  assert.equal(prompts, 2)
  running = false
  confirmation.onCancel()
  await tick()
  assert.deepEqual(events, [], 'Task completion overrode the user cancelling exit')
  window.close()
  await tick()
  assert.equal(prompts, 2, 'An idle window must close without a prompt')
  assert.deepEqual(events, ['inputs', 'lock:true', 'chat', 'documents', 'config', 'complete', 'cancel-memory', 'drain', 'lock:false'])
  assert.equal(window.isDestroyed(), true)

  running = true
  const retryWindow = mountWorkspace()
  queryFailure = true
  retryWindow.close()
  await tick()
  assert.equal(toasts.length, 1)
  assert.deepEqual(events, [], 'A failed query must leave the task running')
  queryFailure = false
  let finishChat
  chatGate = new Promise(resolve => { finishChat = resolve })
  retryWindow.close()
  await tick()
  assert.equal(prompts, 3)
  confirmation.onConfirm()
  await tick()
  assert.deepEqual(events, ['inputs', 'lock:true', 'chat'])
  assert.equal(retryWindow.isDestroyed(), false)
  retryWindow.close()
  await tick()
  assert.equal(prompts, 3, 'Closing again during task draining opened another dialog')
  saveFailure = true
  finishChat()
  await tick()
  assert.equal(retryWindow.isDestroyed(), false, 'Save failure must keep the window open')
  assert.equal(events.at(-1), 'lock:false')
  assert.equal(toasts.length, 2)
  saveFailure = false
  retryWindow.close()
  await tick()
  assert.equal(prompts, 4, 'A failed shutdown must allow a fresh confirmation')
  confirmation.onConfirm()
  await tick()
  assert.equal(retryWindow.isDestroyed(), true)

  const abandonedWindow = mountWorkspace()
  abandonedWindow.close()
  await tick()
  cleanup()
  await tick()
  assert.deepEqual(events, [], 'Unmounting during confirmation started shutdown')
  abandonedWindow.close()
  await tick()
  assert.equal(prompts, 5, 'Unmounted workspace retained a close listener')
  running = false
  const updateWindow = mountWorkspace()
  updateFailure = true
  invoke(updateWindow, 'app:requestUpdate')
  await tick()
  assert.equal(completeReason, 'update', 'Update intent must survive the save/close pipeline')
  assert.equal(updateWindow.isDestroyed(), false, 'Failed updater launch must keep saved workspace open')
  assert.deepEqual(events, ['inputs', 'lock:true', 'chat', 'documents', 'config', 'complete', 'cancel-memory', 'drain', 'apply', 'lock:false'])
  updateFailure = false
  invoke(updateWindow, 'app:requestUpdate')
  await tick()
  assert.equal(updateWindow.isDestroyed(), true)
  cleanup()
  delete globalThis.window
  console.log('Verified close → trusted task query → themed confirmation → workspace shutdown: cancellation, duplicate suppression, completion races, query/save failures, retry, cleanup and persistence ordering.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
