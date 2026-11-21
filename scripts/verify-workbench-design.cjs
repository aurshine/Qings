const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { buildSync } = require('esbuild')
const { app, BrowserWindow } = require('electron')
const root = path.resolve(__dirname, '..')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-workbench-design-'))
app.setPath('userData', temporary)
app.setPath('sessionData', temporary)
app.disableHardwareAcceleration()

const source = `
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Files, GitBranch, BookOpen, Brain, MessageSquare } from 'lucide-react'
import { PlotSketchExplorer } from './src/renderer/src/features/plot/PlotSketchExplorer'
import { MemoryExplorer } from './src/renderer/src/features/creative-rules/MemoryExplorer'
import { ChatExplorer } from './src/renderer/src/features/chat/ChatExplorer'
import { WritingPreferencesPanel } from './src/renderer/src/features/editor/WritingPreferencesPanel'
import { ChatTurnNavigator } from './src/renderer/src/features/chat/ChatTurnNavigator'
import { MarkdownEditor } from './src/renderer/src/components/markdown-editor/MarkdownEditor'
import { useWritingPreferences } from './src/renderer/src/hooks/useWritingPreferences'
import { projectUIStateSnapshot, flushProjectUIStates } from './src/renderer/src/hooks/project-ui-state'
import { applyAppTheme } from './src/renderer/src/themes/appThemes'
import './src/renderer/src/features/chat/chat-workspace.css'
import './src/renderer/src/features/creative-rules/creative-rules-workspace.css'
const project = 'design-project'
window.persisted = {}
window.deleted = 0
window.electronAPI = {
  getProjectUIState: async () => window.persisted,
  patchProjectUIState: async (_, patch) => window.persisted = { ...window.persisted, ...patch, writingPreferences: { ...window.persisted.writingPreferences, ...patch.writingPreferences } },
  chatListSessions: async () => [{ id: 'session-a', title: '雨夜来信的开场设计', createdAt: '2026-10-20T08:30:00Z' }, { id: 'session-b', title: '角色之间的关系与伏笔', createdAt: '2026-10-19T08:30:00Z' }],
  chatDeleteSession: async () => { window.deleted++ },
  reportError: async () => {},
}
window.flushPreferences = flushProjectUIStates
window.currentPreferences = () => projectUIStateSnapshot(project)?.writingPreferences
window.changeTheme = id => applyAppTheme(id)
const library = { projectRef: project, resourceId: 'plot-library', revision: 1, sketches: [], chains: [{ id: 'chain-a', title: '雨夜来信', sketchIds: [] }, { id: 'chain-b', title: '归来的旅人', sketchIds: [] }] }
function Fixture() {
  const [resource, setResource] = useState('plot'), [scope, setScope] = useState({kind:'chain', chainId:'chain-a'})
  const [active, setActive] = useState('turn-1'), [empty, setEmpty] = useState(false), [tool, setTool] = useState('layout')
  const [selectedMemory, setSelectedMemory] = useState('/memory/索引.md'), [memoryDialog, setMemoryDialog] = useState(null)
  const [session, setSession] = useState('session-a'), [content, setContent] = useState('# 雨夜来信\\n\\n雨在黄昏落了下来。林远推开旧书店的门，铃声轻轻响起。\\n\\n柜台上的信封还带着潮湿的水痕。\\n\\n他认得信封上的字，却不记得上一次见到写信的人是什么时候。')
  const { preferences } = useWritingPreferences(project)
  window.showResources = setResource; window.showTool = setTool; window.emptyNavigation = setEmpty
  window.activeTurn = active; window.memoryDialog = memoryDialog
  const memory = { items: [{path:'/memory/索引.md', name:'索引.md'}, {path:'/memory/人物偏好.md', name:'人物偏好.md'}], selected:{path:selectedMemory}, select:item => setSelectedMemory(item.path), setDialog:setMemoryDialog }
  return <div className="app-shell flex h-screen" style={{ background:'var(--aw-bg)', color:'var(--aw-fg)' }}>
    <header className="app-titlebar"><span>Qings · 雨夜来信</span></header>
    <aside className="app-rail flex w-12 flex-col items-center"><div className="app-rail-group"><div className="app-rail-brand">Ae</div>{[Files,GitBranch,BookOpen,Brain,MessageSquare].map((Icon,index) => <button key={index} className="app-rail-button" aria-label={'页面'+index} aria-current={index === 0 ? 'page' : undefined}><Icon /></button>)}</div></aside>
    <aside className="workbench-sidebar flex flex-col shrink-0 overflow-hidden" style={{ width:256 }}>
      {resource === 'plot' ? <PlotSketchExplorer rootPath={project} library={library} scope={scope} onScopeChange={setScope} onSketchSelect={() => {}} onMutation={() => {}} /> : resource === 'memory' ? <MemoryExplorer rootPath={project} memory={memory} /> : <ChatExplorer rootPath={project} activeSessionId={session} onActiveSessionChange={setSession} />}
    </aside>
    <main className="workbench-main flex min-w-0 flex-1 flex-col overflow-hidden"><header className="writing-header"><div className="writing-document-title"><BookOpen size={16} />雨夜来信</div></header><div className="writing-body"><div className="writing-page"><MarkdownEditor sessionId="design-draft" content={content} onChange={setContent} preferences={preferences} editorLabel="文稿 Markdown 原文" /></div></div><footer className="writing-footer">写作，让灵感有迹可循</footer></main>
    <aside className="workbench-companion is-side" style={{width:360}}><div className="companion-tabs"><span>写作助手</span><span>剧情草图</span><span className="aw-badge">{tool === 'layout' ? '排版' : '对话导航'}</span></div><div className="companion-content">{tool === 'layout' ? <WritingPreferencesPanel rootPath={project} /> : <div className="relative flex h-full justify-end"><ChatTurnNavigator turns={empty ? [] : [{id:'turn-1',content:'帮我设计一段雨夜来信的开场',reply:'雨夜中，一封没有署名的信送到了旧书店。',imageCount:0},{id:'turn-2',content:'把角色动机藏进这封未寄出的信里',reply:'通过信纸的折痕与未写出的称呼暗示角色动机。',imageCount:0},{id:'turn-3',content:'调整节奏，让结尾留一点悬念',reply:'让落款停在最后一个尚未写完的字上。',imageCount:0}]} activeId={active} onJump={setActive} /></div>}</div></aside>
  </div>
}
window.changeTheme('ia-dark')
createRoot(document.getElementById('root')).render(<Fixture />)
`
buildSync({ stdin: { contents: source, resolveDir: root, loader: 'tsx' }, bundle: true, jsx: 'automatic', platform: 'browser', format: 'iife', outfile: path.join(temporary, 'fixture.js'), define: { 'process.env.NODE_ENV': '"production"' } })
const style = fs.readdirSync(path.join(root, 'out/renderer/assets')).find(name => /^index-.*\.css$/.test(name))
fs.writeFileSync(path.join(temporary, 'index.html'), `<html><head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(path.join(root, 'out/renderer/assets', style))}"><link rel="stylesheet" href="fixture.css"></head><body><div id="root"></div><script src="fixture.js"></script></body></html>`)

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1500, height: 920, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
  window.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message) })
  const run = code => window.webContents.executeJavaScript(code, true)
  const settle = () => run('new Promise(resolve => setTimeout(resolve, 160))')
  const click = selector => run(`document.querySelector(${JSON.stringify(selector)}).click()`)
  const key = async (keyCode, modifiers = []) => { window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (keyCode === 'Return') window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await settle() }
  const context = async selector => { await run(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,clientX:innerWidth-3,clientY:innerHeight-3}))`); await settle() }
  const shot = async name => { await settle(); fs.writeFileSync(path.join(root, 'out/verification', name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()) }
  const range = async (label, value) => { await run(`(() => { const field = document.querySelector('input[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field, ${value}); field.dispatchEvent(new Event('input',{bubbles:true})); field.dispatchEvent(new Event('change',{bubbles:true})); })()`); await settle() }
  try {
    await window.loadFile(path.join(temporary, 'index.html'))
    await run(`new Promise(resolve => { const start=Date.now(); const poll=()=>document.querySelector('.cm-content') || Date.now()-start > 5000 ? resolve() : setTimeout(poll,50); poll() })`)
    await settle()
    assert.equal(await run(`document.querySelectorAll('.plot-chain-row button').length`), 2, 'Each chain has one full-width action target: ' + await run('document.body.innerText'))
    await context('.plot-chain-row button')
    assert.equal(await run('document.activeElement.textContent'), '重命名剧情链')
    assert.equal(await run(`(() => {const r=document.querySelector('[role=menu]').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && r.left >= 0 && r.top >= 0})()`), true, 'Context menu must fit the viewport')
    await key('Down'); assert.equal(await run('document.activeElement.textContent'), '删除剧情链')
    await key('Escape'); assert.equal(await run('document.activeElement.closest(".plot-chain-row") !== null'), true)
    await key('F10', ['shift']); assert.equal(await run('!!document.querySelector("[role=menu]")'), true)
    await click('[role=menu] button'); await settle()
    assert.equal(await run('document.querySelector("[role=dialog] input").value'), '雨夜来信')
    await key('Escape')
    await run("window.showResources('memory')"); await settle(); await context('.memory-resource-open[aria-pressed=false]')
    await click('[role=menu] button'); await settle()
    assert.equal(await run('window.memoryDialog.action'), 'rename')
    assert.equal(await run('document.querySelector(".memory-resource-open[aria-pressed=true]").textContent.trim()'), '索引', 'Right click must preserve the open document')
    await run("window.showResources('chat')"); await settle(); await context('.chat-session-item')
    await key('End')
    assert.equal(await run('document.activeElement.textContent'), '删除会话', 'End must focus the delete action')
    await key('Return')
    assert.equal(await run('document.querySelector("[role=alertdialog] h2")?.textContent'), '删除会话', 'Keyboard selection must open confirmation: ' + await run('document.body.innerText'))
    assert.equal(await run('window.deleted'), 0, 'Opening a context action must retain confirmation')
    await key('Escape')
    await run("window.showResources('plot')"); await settle()
    await run("window.originalView = document.querySelector('.cm-content').cmTile.root.view; window.originalView.dispatch({selection:{anchor:5}})")
    await range('字距', 1.5); await range('内容宽度', 800)
    assert.equal(await run("window.originalView === document.querySelector('.cm-content').cmTile.root.view && window.originalView.state.selection.main.anchor === 5"), true, 'Typography must preserve the editor instance and selection')
    await run('window.flushPreferences()')
    assert.equal(await run('window.persisted.writingPreferences.letterSpacing'), 1.5)
    assert.equal(await run('window.persisted.writingPreferences.documentWidth'), 800)
    assert.equal(await run('getComputedStyle(document.querySelector(".cm-content")).letterSpacing'), '1.5px')
    assert.equal(await run('getComputedStyle(document.querySelector(".markdown-editor")).maxWidth'), '800px')
    assert.equal(await run('document.querySelector(".writing-preferences-preview p").style.letterSpacing'), '1.5px')
    const railGap = await run(`(() => {const r=[...document.querySelectorAll('.app-rail-button')].map(n=>n.getBoundingClientRect()); return r[1].top-r[0].bottom})()`)
    assert.ok(railGap >= 12, 'Navigation icons need breathing room')
    await shot('workbench-design-dark.png')
    await run("window.showTool('navigator')"); await settle()
    await click('.chat-turn-navigator li:nth-child(2) button'); await settle()
    assert.equal(await run('window.activeTurn'), 'turn-2')
    assert.equal(await run('document.querySelectorAll(".chat-turn-navigator-item[aria-current=location]").length'), 1)
    await run("document.querySelector('.chat-turn-navigator li:nth-child(2) button').focus()"); await shot('workbench-design-navigation.png')
    await run('window.emptyNavigation(true)'); await shot('workbench-design-navigation-empty.png')
    await run("window.showTool('layout'); window.changeTheme('ia-light')"); await shot('workbench-design-light.png')
    await run("window.changeTheme('nord-night'); document.querySelector('.app-shell').dataset.background='true'; document.querySelector('.app-shell').style.background='radial-gradient(ellipse at 20% 20%, #5c677d, #293241 65%, #879ab0)'")
    await context('.plot-chain-row button'); await shot('workbench-design-context.png'); await key('Escape')
    window.setSize(760, 700); await settle()
    assert.equal(await run('document.documentElement.scrollWidth > innerWidth'), false)
    await shot('workbench-design-compact.png')
    console.log('Verified resource context actions, keyboard/focus/viewport behavior, retained delete confirmation, typography shared with editor/preview and persistence, rail spacing and navigator states; screenshots: out/verification/workbench-design-*.png.')
    window.destroy(); app.exit(0)
  } catch (error) { console.error(error); window.destroy(); app.exit(1) }
}).catch(error => { console.error(error); app.exit(1) })
