const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const assert = require('node:assert/strict')
const { app, BrowserWindow } = require('electron')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-live-editor-'))
app.setPath('userData', temporary)
app.disableHardwareAcceleration()

async function verifyLongDocumentScrollbar(webContents) {
  const run = source => webContents.executeJavaScript(source)
  const settle = () => run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
  const position = () => run(`(() => {
    const scroller = document.querySelector('.markdown-editor .cm-scroller')
    const rect = scroller.getBoundingClientRect()
    return { right: rect.right, top: rect.top, bottom: rect.bottom,
      gutter: scroller.offsetWidth - scroller.clientWidth,
      scrollTop: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight }
  })()`)
  const client = webContents.debugger
  await run('window.unmountLongDocument = window.mountLongDocument(); void 0')
  client.attach('1.3')
  try {
    await settle()
    const { right, top, bottom, gutter, max } = await position()
    assert.ok(gutter > 0 && max > 10000, 'The document must show a scrollbar with substantial overflow')
    const x = right - gutter / 2
    const y = top + 65
    const mouse = (type, y, button, buttons) => client.sendCommand('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 })
    await mouse('mouseMoved', y, 'none', 0)
    await mouse('mousePressed', y, 'left', 1)
    await settle()
    assert.equal((await position()).scrollTop, 0, 'Clicking 65px from the top must grab the thumb instead of paging the track')
    await mouse('mouseMoved', Math.round((top + bottom) / 2), 'left', 1)
    await settle()
    const middle = await position()
    assert.ok(middle.scrollTop > middle.max / 3 && middle.scrollTop < middle.max * 2 / 3, `Dragging halfway down must reach the middle (at ${middle.scrollTop} of ${middle.max})`)
    await mouse('mouseMoved', bottom - 8, 'left', 1)
    await settle()
    await mouse('mouseReleased', bottom - 8, 'left', 0)
    await settle()
    const end = await position()
    assert.ok(end.max - end.scrollTop <= 1, `Dragging the thumb must reach the end (at ${end.scrollTop} of ${end.max})`)
  } finally {
    client.detach()
    await run('window.unmountLongDocument()')
  }
  console.log('Verified that the long-document scrollbar can be grabbed near the end of its minimum-length thumb and dragged to the end.')
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  const errors = []
  window.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
  try {
    const { build } = await import('vite')
    await build({ configFile: false, esbuild: { jsx: 'automatic' }, base: './', logLevel: 'error', build: { outDir: 'out/live-editor-verification', rollupOptions: { input: 'scripts/fixtures/live-markdown-editor.html' } } })
    await window.loadFile(path.resolve(__dirname, '../out/live-editor-verification/scripts/fixtures/live-markdown-editor.html'))
    await verifyLongDocumentScrollbar(window.webContents)
    console.log(await window.webContents.executeJavaScript('window.verifyReferenceAppearance()'))
    fs.mkdirSync(path.resolve(__dirname, '../out/verification'), { recursive: true })
    await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
    await new Promise(resolve => setTimeout(resolve, 200))
    fs.writeFileSync(path.resolve(__dirname, '../out/verification/reference-text-highlight.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    await window.webContents.executeJavaScript('window.finishReferenceAppearance()')
    console.log(await window.webContents.executeJavaScript('window.verifyLiveReferences()'))
    console.log(await window.webContents.executeJavaScript('window.verifyReopenedPosition()'))
    console.log(await window.webContents.executeJavaScript('window.verifyExternalViewport()'))
    console.log(await window.webContents.executeJavaScript('window.verifyLineSpacing()'))
    console.log(await window.webContents.executeJavaScript('window.verifyGutterWidth()'))
    console.log(await window.webContents.executeJavaScript('window.verifyPastedLines()'))
    fs.mkdirSync(path.resolve(__dirname, '../out/verification'), { recursive: true })
    await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
    await new Promise(resolve => setTimeout(resolve, 200))
    fs.writeFileSync(path.resolve(__dirname, '../out/verification/live-markdown-editor-paste.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    await window.webContents.executeJavaScript('window.finishPastedLines()')
    window.webContents.debugger.attach('1.3')
    const header = '---\ntype: 剧情\n---\n'
    const skillHeader = '---\nname: Skill\ndescription: 说明\n---\n'
    const cases = [
      { source: '正文', cursor: 0 },
      { source: header + '我抢走了她很多东西对吗', cursor: header.length },
      { source: header + '我抢走了她很多东西对吗', cursor: (header + '我抢走了她很多东西对吗').length },
      { source: header, cursor: header.length },
      { source: header.replaceAll('\n', '\r\n') + '正文', cursor: header.length },
      { source: skillHeader + '资料', cursor: skillHeader.length },
    ]
    for (const { source, cursor } of cases) {
      await window.webContents.executeJavaScript(`window.prepareNativeIME(${JSON.stringify(source)}, ${cursor})`)
      // CodeMirror positions normalize CRLF to one character.
      const sourceCursor = source.includes('\r\n') ? source.indexOf('正文') : cursor
      for (const text of ['n', 'ni', '你']) {
        await window.webContents.debugger.sendCommand('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
        const pending = await window.webContents.executeJavaScript('window.inspectNativeIME()')
        if (!pending.visible.includes(text)) throw new Error('Native IME candidate disappeared: ' + JSON.stringify(pending))
      }
      await window.webContents.debugger.sendCommand('Input.insertText', { text: '你' })
      const result = await window.webContents.executeJavaScript('window.inspectNativeIME()')
      const expected = source.slice(0, sourceCursor) + '你' + source.slice(sourceCursor)
      if (result.source !== expected || !result.visible.includes('你') || result.changes.at(-1) !== result.source) throw new Error('Native IME lost text at the body boundary: ' + JSON.stringify(result))
      await window.webContents.executeJavaScript(`window.verifyNativeIMEHistory(${JSON.stringify(source)}, ${JSON.stringify(expected)})`)
      await window.webContents.executeJavaScript('window.finishNativeIME()')
      if (errors.length) throw new Error(errors.join('\n'))
    }
    window.webContents.debugger.detach()
    console.log('Verified native Chromium IME at plain text and YAML-like body boundaries.')
    console.log(await window.webContents.executeJavaScript('window.verifyLiveMarkdownEditor()'))
    if (errors.length) throw new Error(errors.join('\n'))
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
    await new Promise(resolve => setTimeout(resolve, 200))
    fs.mkdirSync(path.resolve(__dirname, '../out/verification'), { recursive: true })
    fs.writeFileSync(path.resolve(__dirname, '../out/verification/live-markdown-editor.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    for (const [name, theme] of [['dark', 'velvet-plum'], ['light', 'ia-light']]) {
      await window.webContents.executeJavaScript(`window.setPreviewTheme(${JSON.stringify(theme)}); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
      await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
      await new Promise(resolve => setTimeout(resolve, 200))
      fs.writeFileSync(path.resolve(__dirname, `../out/verification/live-markdown-editor-${name}.png`), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    }
    console.log(await window.webContents.executeJavaScript('window.verifyEditorSearchPanel()'))
    for (const [name, theme] of [['dark', 'velvet-plum'], ['light', 'ia-light']]) {
      await window.webContents.executeJavaScript(`window.setPreviewTheme(${JSON.stringify(theme)}); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
      await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
      await new Promise(resolve => setTimeout(resolve, 200))
      fs.writeFileSync(path.resolve(__dirname, `../out/verification/editor-search-${name}.png`), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    }
    await window.webContents.executeJavaScript('window.finishEditorSearchPanel()')
    if (errors.length) throw new Error(errors.join('\n'))
    window.destroy(); app.quit()
  } catch (error) { console.error(error); window.destroy(); app.exit(1) }
})
