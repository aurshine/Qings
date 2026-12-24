const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { buildSync } = require('esbuild')
const { app, BrowserWindow } = require('electron')
const root = path.resolve(__dirname, '..')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-message-ui-'))
app.setPath('userData', temporary)
app.setPath('sessionData', temporary)
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})
const watchdog = setTimeout(() => { console.error('Message UI verification timed out'); app.exit(1) }, 60000)
const source = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { ProjectLinkContext, projectLink } from './src/renderer/src/components/ProjectLink'
window.jumps = []
window.resolveLink = projectLink
import { ChatMessage } from './src/renderer/src/features/chat/ChatMessage'
import { appThemes, applyAppTheme } from './src/renderer/src/themes/appThemes'
window.changeTheme = id => applyAppTheme(id)
window.themeIds = appThemes.map(theme => theme.id)
const cases = {
  short: '请帮我修改[这句话](/fiction/第一章.md#L7)。',
  long: '<SelectedText\\npath="/fiction/第14话 真实之眼.md"\\noffset="1291"\\nlimit="1">\\n&quote;你也是神明，对吧？&quote;\\n</SelectedText> ' + '我觉得最后一句还是再考虑一下，换成和你一样，是神明。'.repeat(100),
  token: 'https://example.com/' + 'abcdefghijklmnop'.repeat(300)
}
window.changeTheme('ia-dark')
createRoot(document.getElementById('root')).render(<ProjectLinkContext.Provider value={(path, line) => window.jumps.push([path, line])}><main className="chat-workspace" style={{ padding: 20, height: '100vh', overflow: 'auto', display: 'grid', alignContent: 'start', gap: 20 }}>
  {Object.entries(cases).map(([id, content]) => <section data-case={id} key={id}>
    <ChatMessage message={{ role: 'user', id, content, timestamp: 0,
      versions: id === 'short' ? { current: 2, branchIds: ['one', 'two'] } : undefined }} onRetryMessage={() => {}} onEditMessage={() => {}} />
    {id === 'short' && <div style={{ marginTop: 18 }}>
      <ChatMessage message={{ role: 'assistant', id: 'reply', content: '可以把[最后一句](</backstage/人物 小传.md#L42-L48>)改成「我和你一样，也是神明」。', timestamp: 0, branchPointId: 'point' }}
        onBranchSession={() => {}} onRetryMessage={() => {}} onEditMessage={() => {}} />
    </div>}
  </section>)}
</main></ProjectLinkContext.Provider>)
`
buildSync({ stdin: { contents: source, resolveDir: root, loader: 'tsx' }, bundle: true, loader: { '.css': 'empty' }, jsx: 'automatic', platform: 'browser', format: 'iife', outfile: path.join(temporary, 'fixture.js'), define: { 'process.env.NODE_ENV': '"production"' } })
const assetDir = path.join(root, 'out/renderer/assets')
const styleFile = fs.readdirSync(assetDir).find(name => /^index-.*\.css$/.test(name))
const chatStyle = fs.readdirSync(assetDir).find(name => /^ChatDialog-.*\.css$/.test(name))
assert.ok(styleFile && chatStyle, 'Run build before verifying message UI')
const links = [styleFile, chatStyle].map(name => `<link rel="stylesheet" href="${pathToFileURL(path.join(assetDir, name))}">`).join('')
fs.writeFileSync(path.join(temporary, 'index.html'), `<html><head><meta charset="utf-8">${links}</head><body><div id="root"></div><script src="fixture.js"></script></body></html>`)
app.whenReady().then(async () => {
  let window
  try {
    window = new BrowserWindow({ show: false, width: 360, height: 1000, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
    const js = code => window.webContents.executeJavaScript(code, true)
    const settle = () => js('new Promise(resolve => setTimeout(resolve, 100))')
    const errors = []
    window.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message) })
    await window.loadFile(path.join(temporary, 'index.html'))
    await settle()
    await js("document.querySelectorAll('[data-case=short] a').forEach(link => link.click())")
    assert.deepEqual(await js('window.jumps'), [['/fiction/第一章.md', 7], ['/backstage/人物 小传.md', 42]])
    assert.deepEqual(await js("resolveLink('references/资料.md#L2-L4', '/skill/demo/SKILL.md')"), { path: '/skill/demo/references/资料.md', line: 2 })
    for (const suffix of ['', '#L0', '#L9-L2', '#L2-L', '#L9007199254740992', '#标题']) {
      assert.deepEqual(await js(`Object.values(resolveLink('/memory/a.md' + ${JSON.stringify(suffix)}))`), ['/memory/a.md', undefined])
    }
    for (const bad of ['file:///fiction/a.md', '//fiction/a.md', '/fiction/%2Fsecret.md', '/fiction/%2e%2e/a.md', '/memory/%xx', '/../../fiction/a.md']) {
      assert.equal(await js(`resolveLink(${JSON.stringify(bad)})`), undefined)
    }
    const themes = await js('window.themeIds')
    for (const width of [320, 520, 1000]) {
      window.setSize(width, 1000)
      for (const theme of themes) {
        await js(`changeTheme(${JSON.stringify(theme)})`)
        await settle()
        assert.equal(await js("Boolean(document.querySelector('[data-case=short] .chat-user-message-toggle'))"), false, 'Short messages need no toggle')
        const actions = await js(`(() => {
          const sample = document.querySelector('[data-case=short]')
          const branch = sample.querySelector('.chat-branch-action')
          const fits = [...sample.querySelectorAll('.chat-message-actions')].every(row => {
            const content = row.previousElementSibling.getBoundingClientRect()
            const bounds = row.getBoundingClientRect()
            const style = getComputedStyle(row)
            return bounds.top > content.bottom && style.opacity === '1' && style.pointerEvents !== 'none'
              && bounds.left >= 0 && bounds.right <= innerWidth && row.scrollWidth <= row.clientWidth + 1
              && [...row.querySelectorAll('button')].every(button => button.offsetHeight >= 28)
          })
          return fits && !sample.querySelector('.chat-message-byline button') &&
            !!sample.querySelector('.chat-author .chat-message-actions .chat-message-versions') &&
            [...sample.querySelectorAll('.chat-message-actions button')].every(button =>
              button.ariaLabel && !button.innerText.trim() && button.querySelector('svg')) &&
            branch?.ariaLabel === '从此处新建分支会话' && branch.offsetWidth >= 28
        })()`)
        assert.ok(actions, 'Message actions must remain visible below the message at ' + width + 'px in ' + theme)
        for (const id of ['long', 'token']) {
          const selector = `[data-case=${id}] .chat-user-message-toggle`
          assert.equal(await js(`document.querySelector('${selector}').textContent.trim()`), '展开全文')
          await js(`document.querySelector('${selector}').click()`)
          await settle()
          const geometry = await js(`(() => {
            const button = document.querySelector('${selector}'), content = document.getElementById(button.getAttribute('aria-controls'))
            const b = button.getBoundingClientRect(), c = content.getBoundingClientRect(), bubble = button.closest('.chat-user-message').getBoundingClientRect()
            return { expanded: button.getAttribute('aria-expanded'), label: button.textContent.trim(), separated: b.top >= c.bottom + 4, inside: b.right <= bubble.right && b.left >= bubble.left, scrollable: content.scrollHeight > content.clientHeight, horizontal: content.scrollWidth <= content.clientWidth + 1, height: c.height, buttonWidth: b.width, position: getComputedStyle(button).position }
          })()`)
          assert.equal(geometry.expanded, 'true')
          assert.equal(geometry.label, '收起')
          assert.ok(geometry.separated, 'Toggle must remain below the entire scroll area, including the scrollbar')
          assert.ok(geometry.inside && geometry.horizontal, 'Long text and URLs must fit narrow message bubbles')
          assert.ok(geometry.scrollable && geometry.height <= 384, 'Expanded messages retain bounded scrolling: ' + JSON.stringify({ width, theme, id, geometry }))
          assert.notEqual(geometry.position, 'absolute')
          assert.ok(geometry.buttonWidth > 30, 'Toggle label and icon must not be squeezed into an icon-only button')
          await js(`document.getElementById(document.querySelector('${selector}').getAttribute('aria-controls')).scrollTop = 200`)
          await js(`document.querySelector('${selector}').focus()`)
          window.webContents.focus()
          window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' })
          window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' })
          await settle()
          assert.equal(await js(`document.querySelector('${selector}').getAttribute('aria-expanded')`), 'false', 'Keyboard activation collapses the message')
          assert.equal(await js(`document.getElementById(document.querySelector('${selector}').getAttribute('aria-controls')).scrollTop`), 0, 'Collapse returns to the beginning of the message')
        }
      }
    }
    const output = path.join(root, 'out/verification')
    fs.mkdirSync(output, { recursive: true })
    window.setSize(420, 880)
    for (const theme of ['ia-light', 'ia-dark']) {
      await js(`changeTheme('${theme}'); document.querySelector('[data-case=token]').style.display = 'none'; document.querySelector('main').scrollTop = 0`)
      await js("document.querySelector('[data-case=long] .chat-user-message-toggle').click()")
      await settle()
      fs.writeFileSync(path.join(output, `chat-message-${theme}.png`), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
      await js("document.querySelector('[data-case=long] .chat-user-message-toggle').click()")
      await settle()
    }
    assert.deepEqual(errors, [])
    console.log(`Verified visible message footers, branch controls and toggles in ${themes.length} themes at 320/520/1000px: short messages, long text, unbroken URLs, scrollbar separation, keyboard activation and collapse scroll reset.`)
  } finally {
    window?.destroy()
    clearTimeout(watchdog)
    if (path.dirname(temporary) !== os.tmpdir() || !path.basename(temporary).startsWith('qings-message-ui-')) throw Error('Unexpected temporary directory')
    try { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 0 }) } catch { /* Electron may retain Windows session locks until exit. */ }
  }
}).then(() => app.quit(), error => { console.error(error); app.exit(1) })
