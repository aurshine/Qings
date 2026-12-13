const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { buildSync } = require('esbuild')
const { app, BrowserWindow } = require('electron')
const root = path.resolve(__dirname, '..')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-ui-system-'))
app.setPath('userData', temporary)
app.setPath('sessionData', temporary)
app.commandLine.appendSwitch('disable-gpu')

// Exercise the actual shared components with real Chromium focus and keyboard input.
const source = `
import './src/renderer/src/features/chat/chat-workspace.css'
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, IconButton, Input, Select, SaveStatus, SegmentedControl } from './src/renderer/src/components/ui/controls'
import { DropdownSelect } from './src/renderer/src/components/ui/DropdownSelect'
import { MenuSurface } from './src/renderer/src/components/ui/Menu'
import { WorkbenchCompanion } from './src/renderer/src/components/WorkbenchCompanion'
import PromptDialog from './src/renderer/src/components/PromptDialog'
import ConfirmDialog from './src/renderer/src/components/ConfirmDialog'
import { ToastContainer } from './src/renderer/src/components/ToastNotification'
import { ModelCatalogProvider } from './src/renderer/src/modelProviders'
import { ToastProvider, showError, useToast } from './src/renderer/src/utils/toastManager'
import { appThemes, applyAppTheme } from './src/renderer/src/themes/appThemes'
window.changeTheme = id => applyAppTheme(id)
window.themeIds = appThemes.map(theme => theme.id)
window.themeSchemes = { light: appThemes.filter(t => t.scheme === 'light').length, dark: appThemes.filter(t => t.scheme === 'dark').length }
window.submissions = 0
window.electronAPI = {
  reportError: async (_area, entry) => { window.lastErrorLog = entry },
  getModelCatalog: async (_root, mode) => mode === 'local' ? [] : [{ name: 'ChatGPT', error: '模型列表请求被限流（HTTP 429），请稍后重试' }],
}
window.showDiagnostic = () => showError('操作失败', new Error("Error invoking remote method 'fixture:read': Error: 访问被拒绝，api_key=fixture-secret\\n请检查权限"))
window.showLongDiagnostic = () => showError('较长的操作名称'.repeat(20), '请求连接失败。' + 'diagnostic-'.repeat(60))
function TestNotifications() {
  const { toasts, dismissToast } = useToast()
  return <ToastContainer toasts={toasts} onDismiss={dismissToast} />
}
function Fixture() {
  const [prompt, setPrompt] = useState(false), [confirm, setConfirm] = useState(false), [menu, setMenu] = useState(false)
  const [selected, setSelected] = useState('first'), [range, setRange] = useState('30')
  const [companion, setCompanion] = useState('assistant')
  const [toasts, setToasts] = useState([])
  const [testCatalog, setTestCatalog] = useState(false)
  window.refreshTestCatalog = () => setTestCatalog(true)
  window.showTestToasts = () => setToasts(['warning', 'error', 'info'].map((level, index) => ({ id: String(index), level, message: index === 0 ? '请先停止当前生成，再切换会话' : '公共通知位置检查', duration: 60000 })))
  return <main style={{ padding: 32, maxWidth: 760 }}>
    <TestNotifications />
    {testCatalog && <ModelCatalogProvider root="fixture">{null}</ModelCatalogProvider>}
    <div id="surface-probes" className="app-shell" style={{ position:'fixed',left:-2000,width:800,height:400 }}>
      <aside className="workbench-sidebar" style={{ background:'var(--aw-sidebar-bg)' }}>侧栏</aside>
      <div className="workbench-main"><div className="chat-empty"><h2>一起推进你的故事</h2><p>讨论情节、打磨文字</p></div></div>
      <div className="chat-composer-surface"><Input aria-label="表面测试输入" /></div>
      <div className="writing-page" style={{ background:'var(--aw-panel-bg)' }}>幕后企划</div>
    </div>
    <h1 style={{ fontSize: 20, marginBottom: 24 }}>Qings · 公共界面组件</h1>
    <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
      <Button id="prompt-trigger" variant="primary" onClick={() => setPrompt(true)}>输入标题</Button>
      <Button id="confirm-trigger" variant="secondary" onClick={() => setConfirm(true)}>确认操作</Button>
      <Button id="disabled" disabled>不可用</Button>
      <IconButton label="图标操作">+</IconButton>
    </div>
    <p id="caption" className="text-muted" style={{ fontSize: 12, marginBottom: 16 }}>统一的辅助说明、焦点与状态层级</p>
    <Input aria-label="测试输入" placeholder="输入文本" /><Select aria-label="原生选择"><option>原生下拉</option></Select>
    <div style={{ marginTop: 16, marginBottom: 16 }}><DropdownSelect value={selected} label="模型选择" options={[{value:'first',label:'第一个模型',group:'Google Gemini',description:'gemini-first'}, {value:'second',label:'第二个模型',group:'Google Gemini',description:'gemini-second'}, {value:'third',label:'第三个模型',group:'DeepSeek',description:'deepseek-third'}]} onChange={setSelected} /></div>
    <SegmentedControl label="时段" value={range} options={['7','30','90'].map(value => ({value,label:value + ' 天'}))} onChange={setRange} />
    <div style={{ display:'flex',gap:16,marginTop:24 }}><SaveStatus /><SaveStatus dirty /><SaveStatus saving /><SaveStatus error /></div>
    <div style={{ position:'relative',marginTop:24 }}><Button id="menu-trigger" onClick={() => setMenu(true)}>打开菜单</Button>{menu && <MenuSurface label="测试菜单" onClose={() => setMenu(false)}><Button>第一项</Button><Button disabled>不可用项</Button><Button>最后一项</Button></MenuSurface>}</div>
    <div style={{ display:'flex',width:360,height:180,marginTop:24,'--workbench-sidebar-width':'0px' }}><WorkbenchCompanion value={companion} onChange={setCompanion} visible fullPage={false} collapsed={false} onCollapse={() => {}} panels={[
      {id:'assistant',label:'写作助手',icon:null,content:<Input aria-label="保留工具草稿" />},
      {id:'backstage',label:'幕后企划',icon:null,content:<p>幕后企划页面</p>},
      {id:'annotations',label:'批注',icon:null,content:<p>批注页面</p>},
      {id:'notes',label:'写作笔记',icon:null,content:<p>写作笔记页面</p>}
    ]} /></div>
    <PromptDialog visible={prompt} title="输入标题" maxLength={20} defaultValue="默认标题" onCancel={() => setPrompt(false)} onConfirm={() => { window.submissions++; setPrompt(false) }} />
    <ConfirmDialog visible={confirm} title="危险操作" message="检查默认焦点、Tab 循环和关闭后的焦点返回。" onCancel={() => setConfirm(false)} onConfirm={() => setConfirm(false)} />
    <ToastContainer toasts={toasts} onDismiss={id => setToasts(items => items.filter(item => item.id !== id))} />
  </main>
}
window.changeTheme('ia-light')
createRoot(document.getElementById('root')).render(<ToastProvider><Fixture /></ToastProvider>)
`
buildSync({ stdin: { contents: source, resolveDir: root, loader: 'tsx' }, bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', outfile: path.join(temporary, 'fixture.js'), define: { 'process.env.NODE_ENV': '"production"' } })
const styleFile = fs.readdirSync(path.join(root, 'out/renderer/assets')).find(name => /^index-.*\.css$/.test(name))
assert.ok(styleFile, 'Run build before verifying UI')
fs.writeFileSync(path.join(temporary, 'index.html'), `<html><head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(path.join(root, 'out/renderer/assets', styleFile))}"><link rel="stylesheet" href="fixture.css"></head><body><div id="root"></div><script src="fixture.js"></script></body></html>`)

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  const evaluate = source => window.webContents.executeJavaScript(source, true)
  const settle = () => evaluate('new Promise(resolve => setTimeout(resolve, 200))')
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
  const key = async (keyCode, modifiers = []) => { window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await settle() }
  const focused = () => evaluate('document.activeElement.textContent.trim()')
  try {
    await window.loadFile(path.join(temporary, 'index.html')); await settle()
    await evaluate('window.showTestToasts()'); await settle()
    const verifyToastPosition = async () => {
      const result = await evaluate(`(() => {
        const stack = document.querySelector('.aw-toast-stack'), rect = stack.getBoundingClientRect();
        const cards = [...stack.children].map(node => { const bounds = node.getBoundingClientRect(); return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right }; });
        return { top: rect.top, right: innerWidth - rect.right, left: rect.left, bottom: rect.bottom, height: innerHeight, cards };
      })()`)
      assert.equal(result.top, 18, 'Notifications must stay at the top right')
      assert.equal(result.right, 18, 'Notifications must retain the right inset')
      assert.ok(result.left >= 0 && result.bottom <= result.height, 'Notification stack must fit the viewport')
      assert.equal(result.cards.length, 3)
      assert.ok(result.cards.every((card, index) => card.left >= 0 && (index === 0 || card.top >= result.cards[index - 1].bottom)), 'All notification levels must stack downward without overlapping')
    }
    await verifyToastPosition()
    window.setSize(360, 700); await settle(); await verifyToastPosition()
    await click('.aw-toast-close'); await settle(); await settle()
    assert.equal(await evaluate("document.querySelectorAll('.aw-toast').length"), 2, 'Notifications remain dismissible')
    await click('.aw-toast-close'); await settle(); await settle()
    await click('.aw-toast-close'); await settle(); await settle()
    assert.equal(await evaluate("document.querySelector('.aw-toast-stack')"), null, 'Dismissed stack must be removed')
    await evaluate('window.showDiagnostic(); window.refreshTestCatalog()'); await settle()
    await evaluate("window.dispatchEvent(new Event('focus'))"); await settle()
    assert.equal(await evaluate("document.querySelectorAll('.aw-toast').length"), 1, 'Background failures must not add notifications')
    await evaluate("window.dispatchEvent(new Event('qings:refresh-models'))"); await settle()
    const details = await evaluate("Array.from(document.querySelectorAll('.aw-toast-detail'), node => node.textContent)")
    assert(details.includes('ChatGPT：模型列表请求被限流（HTTP 429），请稍后重试'), 'Catalog toast must identify the provider and the actual failure')
    assert(details.includes('访问被拒绝，api_key=[REDACTED]\n请检查权限'), 'Error toast must show a redacted message without the IPC wrapper or stack')
    await click('.aw-toast-close'); await settle(); await settle()
    await click('.aw-toast-close'); await settle(); await settle()
    await evaluate(`window.electronAPI.getModelCatalog = async () => [{ name: 'ChatGPT', authorizationRequired: true, error: '请重新登录' }]
      window.dispatchEvent(new Event('focus'))`); await settle()
    assert.equal(await evaluate("document.querySelector('.aw-toast-detail')?.textContent"), '请重新登录')
    await click('.aw-toast-close'); await settle(); await settle()
    await evaluate("window.dispatchEvent(new Event('focus'))"); await settle()
    assert.equal(await evaluate("document.querySelectorAll('.aw-toast-detail').length"), 0, 'Dismissed authorization notice must not recur on focus')
    await evaluate('window.showLongDiagnostic()'); await settle()
    const preview = await evaluate(`Array.from(document.querySelectorAll('.aw-toast-title, .aw-toast-detail'), node => ({
      visibleLines: node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
      clipped: node.scrollHeight > node.clientHeight,
    }))`)
    assert.equal(preview.length, 2)
    assert(preview.every(part => part.clipped && part.visibleLines <= 2.01), 'Long titles and details must fit within two visible lines each')
    await click('.aw-toast-close'); await settle(); await settle()
    window.setSize(1000, 800); await settle()
    await evaluate("document.querySelector('#prompt-trigger').focus()")
    await click('#prompt-trigger'); await settle()
    assert.equal(await evaluate('document.activeElement.tagName'), 'INPUT')
    assert.equal(await evaluate("document.querySelector('#root').inert"), true)
    await evaluate("document.querySelector('#disabled').focus()")
    assert.equal(await evaluate('document.activeElement.tagName'), 'INPUT', 'Background cannot take focus')
    await evaluate("document.querySelector('[role=dialog] input').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})); document.querySelector('[role=dialog] input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))")
    assert.equal(await evaluate('window.submissions'), 0, 'IME Enter must not submit')
    await evaluate("document.querySelector('[role=dialog] input').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
    await key('Escape')
    assert.equal(await evaluate('document.activeElement.id'), 'prompt-trigger')
    assert.equal(await evaluate("document.querySelector('#root').inert"), false)
    await evaluate("document.querySelector('#confirm-trigger').focus()")
    await click('#confirm-trigger'); await settle()
    assert.equal(await focused(), '取消', 'Dangerous confirmation must start on cancel')
    await key('Tab', ['shift'])
    assert.equal(await focused(), '确认删除', 'Shift Tab wraps inside dialog')
    await key('Tab')
    assert.equal(await focused(), '取消', 'Tab wraps inside dialog')
    await key('Escape')
    assert.equal(await evaluate('document.activeElement.id'), 'confirm-trigger')
    await evaluate("document.querySelector('[role=combobox]').focus()")
    await key('Space'); await key('End'); await key('Return')
    assert.ok((await focused()).includes('第三个模型'))
    await key('Space'); await key('Home'); await key('Escape')
    assert.equal(await evaluate('Boolean(document.querySelector("[role=listbox]"))'), false)
    await key('Space'); await key('Tab')
    assert.equal(await evaluate('Boolean(document.querySelector("[role=listbox]"))'), false)
    await evaluate("document.querySelector('#menu-trigger').focus()")
    await click('#menu-trigger'); await settle(); assert.equal(await focused(), '第一项')
    await key('Down'); assert.equal(await focused(), '最后一项', 'Menu skips disabled items')
    await key('Escape'); assert.equal(await evaluate('document.activeElement.id'), 'menu-trigger')
    await evaluate("document.querySelector('[aria-label=时段] button[aria-pressed=true]').focus()")
    await key('Right'); assert.equal(await focused(), '90 天')
    await evaluate(`document.querySelector('[aria-label="保留工具草稿"]').value = '保留草稿'`)
    await click('#companion-tab-more'); await settle(); assert.equal(await focused(), '写作笔记')
    await click('.companion-more-menu button'); await settle()
    assert.equal(await evaluate(`document.querySelector('.companion-notes').inert`), false)
    assert.equal(await evaluate(`document.querySelector('#companion-tab-more').getAttribute('aria-pressed')`), 'true')
    assert.equal(await evaluate(`document.querySelectorAll('.companion-panel:not(.hidden)').length`), 1)
    await click('#companion-tab-more'); await settle(); await key('Escape')
    assert.equal(await evaluate('document.activeElement.id'), 'companion-tab-more')
    await click('#companion-tab-assistant'); await settle()
    assert.equal(await evaluate(`document.querySelector('[aria-label="保留工具草稿"]').value`), '保留草稿')
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('[title]')].map(element => element.getAttribute('title'))`), [], 'Shared controls should have no native hover prompts')
    const companionBounds = await evaluate(`(() => { const sidebar=document.querySelector('.workbench-companion'), side=sidebar.getBoundingClientRect(); return {left:side.left,right:side.right,width:side.width,tabs:[...document.querySelectorAll('.companion-tabs button')].map(button=>{const rect=button.getBoundingClientRect();return {label:button.textContent,left:rect.left,right:rect.right,width:rect.width};})}; })()`)
    assert.ok(companionBounds.tabs.every(tab => tab.left >= companionBounds.left && tab.right <= companionBounds.right), 'Tabs and collapse control must fit the fixed sidebar width: ' + JSON.stringify(companionBounds))
    const debuggerClient = window.webContents.debugger
    debuggerClient.attach()
    try {
      await debuggerClient.sendCommand('DOM.enable')
      await debuggerClient.sendCommand('CSS.enable')
      const { root: { nodeId: documentId } } = await debuggerClient.sendCommand('DOM.getDocument')
      for (const id of ['assistant', 'backstage', 'annotations']) {
        const selector = `#companion-tab-${id}`
        const { nodeId } = await debuggerClient.sendCommand('DOM.querySelector', { nodeId: documentId, selector })
        await debuggerClient.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] })
        await settle()
        const state = await evaluate(`(() => {
          const tab = document.querySelector('${selector}'), style = getComputedStyle(tab);
          return { background: style.backgroundColor, blur: style.backdropFilter, title: tab.getAttribute('title') };
        })()`)
        assert.deepEqual(state, { background: 'rgba(0, 0, 0, 0)', blur: 'none', title: null }, `${id}: hovering a companion tab must show no background or tooltip`)
        await debuggerClient.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
      }
    } finally {
      debuggerClient.detach()
    }
    const output = path.join(root, 'out/verification'); fs.mkdirSync(output, { recursive: true })
    const themes = await evaluate('window.themeIds')
    const schemes = await evaluate('window.themeSchemes')
    assert.deepEqual(schemes, { light: 13, dark: 13 }, 'Built-in themes must provide 13 light and 13 dark options')
    await click('[role=combobox]'); await settle()
    for (const theme of themes) {
      await evaluate(`window.changeTheme(${JSON.stringify(theme)})`); await settle()
      const result = await evaluate(`(() => {
        const luminance = color => { const numbers = color.match(/[\\d.]+/g).slice(0,3).map(Number); const channels = color.startsWith('color(') ? numbers : numbers.map(value => value / 255); return channels.map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum,value,index) => sum + value * [.2126,.7152,.0722][index],0) }
        const contrast = (a,b) => { const x = luminance(a), y = luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05) }
        const primary = getComputedStyle(document.querySelector('#prompt-trigger')), caption = getComputedStyle(document.querySelector('#caption'))
        return { contrast: contrast(primary.color,primary.backgroundColor), captionContrast: contrast(caption.color,getComputedStyle(document.body).backgroundColor), captionOpacity: caption.opacity, captionSize: parseFloat(caption.fontSize), disabled: document.querySelector('#disabled').disabled, compact: primary.minHeight }
      })()`)
      assert.ok(result.contrast >= 4.5, `${theme}: primary label contrast ${result.contrast}`)
      assert.ok(result.captionContrast >= 4.5, `${theme}: caption contrast ${result.captionContrast}`)
      assert.equal(result.captionOpacity, '1'); assert.ok(result.captionSize >= 12); assert.equal(result.compact, '32px'); assert.equal(result.disabled, true)
      const surfaces = await evaluate(`(() => {
        const probe = document.querySelector('#surface-probes');
        const canvas = document.createElement('canvas'), context = canvas.getContext('2d'); canvas.width = canvas.height = 1;
        const rgba = color => { context.clearRect(0,0,1,1); context.fillStyle = color; context.fillRect(0,0,1,1); return [...context.getImageData(0,0,1,1).data]; };
        const luminance = color => rgba(color).slice(0,3).map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum,value,index) => sum + value * [.2126,.7152,.0722][index],0);
        const contrast = (a,b) => { const x = luminance(a), y = luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
        const main = getComputedStyle(probe.querySelector('.workbench-main'));
        const solid = [...probe.querySelectorAll('.workbench-sidebar,.workbench-main,.chat-composer-surface,.writing-page,.aw-input')].every(node => rgba(getComputedStyle(node).backgroundColor)[3] === 255);
        const text = [...probe.querySelectorAll('.chat-empty h2,.chat-empty p')].every(node => getComputedStyle(node).opacity === '1' && contrast(getComputedStyle(node).color,main.backgroundColor) >= 4.5);
        probe.dataset.background = 'true';
        const imageAlpha = rgba(getComputedStyle(probe.querySelector('.workbench-main')).backgroundColor)[3];
        const imageInputAlpha = rgba(getComputedStyle(probe.querySelector('.aw-input')).backgroundColor)[3];
        probe.style.setProperty('--aw-transparency','100%');
        const [r,g,b,a] = rgba(main.backgroundColor);
        const minimum = Math.min(...[0,255].map(value => {
          const mixed = [r,g,b].map(channel => Math.round((channel*a + value*(255-a))/255));
          return contrast(main.color, 'rgb(' + mixed.join(',') + ')');
        }));
        probe.style.removeProperty('--aw-transparency');
        delete probe.dataset.background;
        return { solid, text, blur:main.backdropFilter, imageAlpha, imageInputAlpha, minimum };
      })()`)
      assert.equal(surfaces.solid, true, `${theme}: no-image surfaces must be opaque`)
      assert.ok(surfaces.minimum >= 4.5, `${theme}: manuscript contrast over black/white ${surfaces.minimum}`)
      assert.equal(surfaces.text, true, `${theme}: empty chat text must remain readable`)
      assert.equal(surfaces.blur, 'none', `${theme}: no-image canvas needs no blur`)
      assert.ok(surfaces.imageAlpha > 0 && surfaces.imageAlpha < 255 && surfaces.imageInputAlpha > 0 && surfaces.imageInputAlpha < 255, `${theme}: picture-backed surfaces must transmit the image`)
      assert.equal(await evaluate(`(() => {
        const groups = [...document.querySelectorAll('.aw-select-group')], heading = getComputedStyle(groups[1]), option = getComputedStyle(document.querySelector('.aw-select-option')), rule = getComputedStyle(groups[1], '::after');
        return groups.length === 2 && heading.color !== option.color && parseFloat(heading.fontSize) < parseFloat(option.fontSize) && Number(heading.fontWeight) > Number(option.fontWeight) && rule.height === '1px';
      })()`), true, `${theme}: provider headings must differ from model options`)
      if (['ia-light', 'ia-dark', 'celadon-porcelain'].includes(theme)) fs.writeFileSync(path.join(output, `ui-system-${theme}.png`), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
    }
    await key('Escape')
    await click('#prompt-trigger'); await settle()
    const profile = async id => {
      await evaluate(`window.changeTheme(${JSON.stringify(id)})`); await settle()
      return evaluate(`(() => {
        const dialog = document.querySelector('.aw-dialog')
        return {
          mode: getComputedStyle(document.documentElement).colorScheme,
          control: getComputedStyle(document.querySelector('.aw-input')).borderRadius,
          overlay: getComputedStyle(dialog).borderRadius,
          shadow: getComputedStyle(dialog).boxShadow,
          title: getComputedStyle(dialog.querySelector('h2')).fontFamily
        }
      })()`)
    }
    const soft = await profile('ia-light')
    const crisp = await profile('ia-dark')
    const paper = await profile('warm-parchment')
    assert.equal(soft.mode, 'light')
    assert.equal(crisp.mode, 'dark')
    assert.equal(paper.mode, 'light')
    assert.ok(parseFloat(crisp.control) < parseFloat(paper.control) && parseFloat(paper.control) < parseFloat(soft.control))
    assert.ok(parseFloat(crisp.overlay) < parseFloat(paper.overlay) && parseFloat(paper.overlay) < parseFloat(soft.overlay))
    assert.equal(new Set([soft.shadow, crisp.shadow, paper.shadow]).size, 3)
    assert.match(paper.title, /Georgia/)
    assert.doesNotMatch(soft.title, /Georgia/)
    assert.deepEqual(await profile('constructor'), soft, 'Unknown theme falls back to the default')
    await key('Escape')
    window.setSize(560, 700); await evaluate("window.changeTheme('ia-light')"); await settle()
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    console.log(`Verified top-right notifications and dismissal at wide/narrow sizes, shared controls, modal isolation and focus return, IME, menu/select/segment keyboard navigation, ${themes.length} theme contrasts, and compact layout.`)
    window.destroy(); app.exit(0)
  } catch (error) { console.error(error); window.destroy(); app.exit(1) }
}).catch(error => { console.error(error); app.exit(1) })
