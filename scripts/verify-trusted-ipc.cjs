const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const Module = require('node:module')
require('./register-typescript.cjs')

const handlers = new Map()
let window
class TestWindow extends EventEmitter {
  constructor(options) {
    super()
    this.options = options
    this.webContents = new EventEmitter()
    this.webContents.id = 7
    this.webContents.mainFrame = { url: 'qings://app/index.html' }
    this.webContents.setWindowOpenHandler = handler => { this.openHandler = handler }
    window = this
  }
  loadURL(url) { this.url = url; return Promise.resolve() }
  show() { this.visible = true }
  isVisible() { return Boolean(this.visible) }
  isDestroyed() { return false }
  isMinimized() { return Boolean(this.minimized) }
  restore() { this.minimized = false }
  focus() { this.focused = true }
}
TestWindow.getAllWindows = () => window ? [window] : []
const testApp = new EventEmitter()
testApp.isPackaged = false
let ownsLock = false
testApp.requestSingleInstanceLock = () => ownsLock
const electron = {
  app: testApp,
  BrowserWindow: TestWindow,
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
  nativeImage: { createFromPath: () => ({}) },
  protocol: { registerSchemesAsPrivileged: () => {} },
  shell: { openExternal: () => { throw new Error('Unexpected external navigation') } },
}
const originalLoad = Module._load
let desktop
try {
  Module._load = function (request, ...args) {
    if (request === 'electron') return electron
    if (request === '@electron-toolkit/utils') return { is: { dev: false } }
    return originalLoad.call(this, request, ...args)
  }
  desktop = require('../src/main/desktop/window.ts')
} finally {
  Module._load = originalLoad
}

assert.equal(desktop.claimSingleInstance(), false)
assert.equal(testApp.listenerCount('second-instance'), 0)
ownsLock = true
assert.equal(desktop.claimSingleInstance(), true)
testApp.emit('second-instance')
assert.equal(window, undefined, 'Early activation must not create a window')
desktop.createWindow()
testApp.emit('second-instance')
assert.equal(window.visible, undefined, 'Duplicate launch bypassed startup readiness')
window.emit('ready-to-show')
assert.equal(window.visible, undefined, 'Window was shown before the project theme was ready')
desktop.markWindowThemeReady(window.webContents.id)
assert.equal(window.visible, true, 'Window stayed hidden after the project theme was ready')
assert.equal(window.focused, true, 'Queued activation did not focus the ready window')
window.minimized = true
window.focused = false
testApp.emit('second-instance')
assert.equal(window.minimized, false)
assert.equal(window.focused, true)
desktop.handleTrustedIpc('test:echo', (_event, input) => input)
const invoke = handlers.get('test:echo')
const sender = window.webContents
assert.equal(invoke({ sender, senderFrame: sender.mainFrame }, 'trusted'), 'trusted')
assert.throws(() => invoke({ sender, senderFrame: null }, 'blocked'), /未授权/)
assert.throws(() => invoke({ sender, senderFrame: { url: 'qings://app/frame' } }, 'blocked'), /未授权/)
assert.throws(() => invoke({ sender: { id: 8, mainFrame: sender.mainFrame }, senderFrame: sender.mainFrame }, 'blocked'), /未授权/)
sender.mainFrame.url = 'https://untrusted.example/'
assert.throws(() => invoke({ sender, senderFrame: sender.mainFrame }, 'blocked'), /未授权/)
sender.mainFrame.url = 'qings://app/index.html'
sender.emit('destroyed')
assert.throws(() => invoke({ sender, senderFrame: sender.mainFrame }, 'blocked'), /未授权/)
assert.deepEqual(window.openHandler({ url: 'file:///C:/private.txt' }), { action: 'deny' })
assert.equal(window.options.webPreferences.sandbox, true)
assert.equal(window.options.webPreferences.contextIsolation, true)
assert.equal(window.options.webPreferences.nodeIntegration, false)

const events = new EventEmitter()
let bridge
try {
  Module._load = function (request, ...args) {
    if (request === 'electron') return { ipcRenderer: events, contextBridge: { exposeInMainWorld: (name, api) => { assert.equal(name, 'electronAPI'); bridge = api } } }
    return originalLoad.call(this, request, ...args)
  }
  require('../src/preload/index.ts')
} finally { Module._load = originalLoad }
for (const removed of ['aiTestConnection', 'hasApiKey', 'listMemory', 'readCreativeMemory', 'saveCreativeMemory']) {
  assert.equal(Object.hasOwn(bridge, removed), false, 'Removed IPC method still exposed: ' + removed)
}
for (const [method, channel] of [
  ['onCloseRequested', 'app:closeRequested'], ['onAiChatStreamChunk', 'ai:chat-stream:chunk'],
  ['onAiChatStreamEnd', 'ai:chat-stream:end'], ['onMemoryError', 'ai:memory-error'], ['onAiResourceChanged', 'ai:resource-changed'],
  ['onAppUpdateState', 'app:updateStateChanged'],
]) {
  const first = [], second = [], payload = { requestId: 'fixture' }
  const removeFirst = bridge[method]((...args) => first.push(args))
  const removeSecond = bridge[method]((...args) => second.push(args))
  events.emit(channel, { privileged: true }, payload)
  assert.deepEqual(first, [method === 'onCloseRequested' ? [undefined] : [payload]], 'Electron event objects must not cross the bridge')
  removeFirst()
  events.emit(channel, {}, payload)
  assert.equal(first.length, 1)
  assert.equal(second.length, 2, 'One cleanup removed a different subscriber')
  removeSecond()
  assert.equal(events.listenerCount(channel), 0, 'Subscription cleanup leaked a listener')
}
console.log('Verified trusted IPC, narrow preload events with independent cleanup, and theme-ready window visibility.')
