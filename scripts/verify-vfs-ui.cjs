const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, ipcMain } = require('electron')
const { prepareVerificationSession, serveRenderer, assertRendererSecurity } = require('./electron-verification-harness.cjs')
const { loadPiFixture } = require('./pi-verification-fixture.cjs')
const { verifyContextMenu } = require('./context-menu-verification.cjs')

const profile = prepareVerificationSession('qings-vfs-ui-')
const output = path.resolve('out/verification')
let window
let destination
async function main() {
  await app.whenReady()
  const project = path.join(profile, 'project')
  const exported = path.join(profile, 'exported')
  fs.mkdirSync(project)
  fs.mkdirSync(exported)
  fs.writeFileSync(path.join(profile, 'last-project.json'), JSON.stringify({ path: project }))
  let closeSender
  let rejectBundledSkillUpdate = false
  let holdSketchUpdate = false
  let releaseSketchUpdate
  let holdPlotOrder = false
  let releasePlotOrder
  let plotListCalls = 0
  globalThis.__vfsUI = {
    getPath: () => profile, getAppPath: () => process.cwd(),
    handle(channel, handler) {
      ipcMain.handle(channel, async (event, ...args) => {
        if (channel === 'plotSketch:list') plotListCalls++
        if (channel === 'skill:updateBundled' && rejectBundledSkillUpdate) throw new Error('模拟 Skill 更新失败')
        if (channel === 'plotSketch:update' && holdSketchUpdate) {
          holdSketchUpdate = false
          const reply = await handler(event, ...args)
          await new Promise(resolve => { releaseSketchUpdate = resolve })
          return reply
        }
        if (holdPlotOrder && (channel === 'plotSketch:configureChains' || channel === 'plotSketch:setChainOrder')) {
          holdPlotOrder = false
          const reply = await handler(event, ...args)
          await new Promise(resolve => { releasePlotOrder = resolve })
          return reply
        }
        return handler(event, ...args)
      })
    },
    saveDialog: () => destination,
    completeClose: senderId => { closeSender = senderId },
  }
  const registrations = [
    ['app', 'registerAppHandlers'], ['project', 'registerProjectHandlers'], ['files', 'registerFileHandlers'],
    ['manuscripts', 'registerManuscriptHandlers'], ['settings', 'registerSettingsHandlers'], ['sketches', 'registerSketchHandlers'],
    ['skills', 'registerSkillHandlers'], ['sessions', 'registerSessionHandlers'],
  ]
  const services = await loadPiFixture([
    "export { getProjectVfs } from './src/main/project/project-vfs'",
    "export { projectRefForRoot, publishProjectResourceChanged } from './src/main/desktop/project-context'",
    "export { createProjectTools } from './src/main/llm/registry/tool-registry'",
    ...registrations.map(([file, fn]) => "import { " + fn + " } from './src/main/ipc/" + file + "'"),
    ...registrations.map(([, fn]) => fn + '()'),
  ].join('\n'), 'vfs-ui', {
    electron: [
      'export const app = globalThis.__vfsUI;',
      'export const dialog = { showSaveDialog: () => globalThis.__vfsUI.saveDialog() };',
      'export const shell = {}, net = {}, utilityProcess = {}, safeStorage = {};',
    ].join('\n'),
    '../desktop/window': 'export const handleTrustedIpc = globalThis.__vfsUI.handle; export const markWindowThemeReady = () => {}; export const completeWindowClose = globalThis.__vfsUI.completeClose;',
  })
  serveRenderer(path.resolve('out/renderer/index.html'))
  window = new BrowserWindow({
    show: false, width: 1300, height: 900,
    webPreferences: { preload: path.resolve('out/preload/index.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false, offscreen: true },
  })
  await window.loadURL('qings://app/index.html')
  const run = source => window.webContents.executeJavaScript(source, true)
  async function until(expression) {
    const end = Date.now() + 10000
    do {
      if (await run(expression)) return
      await new Promise(resolve => setTimeout(resolve, 100))
    } while (Date.now() < end)
    throw new Error('Renderer condition failed: ' + expression + '\n' + await run('document.body.innerText'))
  }
  const button = label => "Array.from(document.querySelectorAll('button')).find(node => node.getAttribute('aria-label') === " + JSON.stringify(label) + " || node.textContent.trim() === " + JSON.stringify(label) + ')'
  fs.mkdirSync(output, { recursive: true })
  const screenshot = async name => {
    await run("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))")
    fs.writeFileSync(path.join(output, name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
  }
  const editor = "document.querySelector('.writing-page .cm-content')?.cmTile?.root?.view"
  const fileRow = name => `document.querySelector('[role=treeitem][aria-label="${name}"]')`
  const openFileMenu = name => run(`${fileRow(name)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`)
  const saveAs = "Array.from(document.querySelectorAll('[role=menu] button')).find(node => node.textContent.trim() === '另存为…')"
  await until("document.body.innerText.includes('选择或新建文稿')")
  const expandCompanion = button('展开右侧边栏')
  const collapseCompanion = button('收起右侧边栏')
  const assertCompanionUnfocused = async () => {
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
    assert.equal(await run(`Boolean(${expandCompanion}) && document.activeElement !== ${expandCompanion}`), true, 'Mounting with the sidebar collapsed must not focus its expand button')
  }
  await assertCompanionUnfocused()
  await run(`${button('设置')}.click()`)
  await until(`!${expandCompanion}`)
  await run(`${button('外观')}?.click()`)
  await until("document.querySelectorAll('.aw-theme-card').length === 26")
  assert.equal(await run(`(() => {
    const background = document.querySelector('.aw-background-section')
    const themes = document.querySelector('.aw-theme-section')
    return background.nextElementSibling === themes &&
      background.getBoundingClientRect().bottom < themes.getBoundingClientRect().top
  })()`), true, '背景自定义 should appear above the theme picker with a gap')
  assert.equal(await run(`Array.from(document.querySelectorAll('.aw-theme-card')).every(card => {
    const preview = card.querySelector('.aw-theme-preview')
    return preview.textContent.trim() === '' && preview.querySelectorAll('.aw-theme-preview-page i').length === 3
  })`), true, 'Each theme preview must show sample lines without text')
  const themeCard = label => `[...document.querySelectorAll('.aw-theme-card')].find(card => card.querySelector('.aw-theme-name').textContent.trim() === ${JSON.stringify(label)})`
  const darkCard = themeCard('静夜墨影')
  const paperCard = themeCard('麦穗暖纸')
  await run(`${paperCard}.click()`)
  await until(`${paperCard}.getAttribute('aria-pressed') === 'true' && document.documentElement.dataset.awThemeStyle === 'paper'`)
  assert.equal(await run(`getComputedStyle(${darkCard}.querySelector('.aw-theme-preview')).colorScheme`), 'dark', 'Each preview must use its own color scheme')
  await screenshot('theme-settings-paper.png')
  await run(`${darkCard}.click()`)
  await until(`${darkCard}.getAttribute('aria-pressed') === 'true' && getComputedStyle(document.documentElement).colorScheme === 'dark'`)
  await screenshot('theme-settings-dark.png')
  assert.equal(await run(`getComputedStyle(document.querySelector('.app-shell')).backgroundColor === getComputedStyle(document.body).backgroundColor`), true, 'Shell and body must switch together before the first captured frame')
  await run(`${button('Token 用量')}.click()`)
  await until("Boolean(document.querySelector('.recharts-area-curve'))")
  assert.equal(await run(`getComputedStyle(document.querySelector('.recharts-area-curve')).stroke === getComputedStyle(document.querySelector('.usage-dot-input')).backgroundColor`), true, 'Usage chart must share the active accent color')
  const themeProject = services.projectRefForRoot(fs.realpathSync(project))
  await until(`window.electronAPI.getProjectUIState(${JSON.stringify(themeProject)}).then(state => state.appearance?.themeId === 'ia-dark')`)
  await window.loadURL('qings://app/index.html')
  await until("document.body.innerText.includes('选择或新建文稿') && getComputedStyle(document.documentElement).colorScheme === 'dark'")
  await run(`${button('设置')}.click()`)
  await until(`Boolean(${darkCard})`)
  await run(`(() => {
    window.backgroundMatches = [];
    window.Worker = class extends Worker {
      postMessage(image) {
        const result = { started: performance.now(), done: false };
        this.measurement = result;
        window.backgroundMatches.push(result);
        this.addEventListener('message', event => {
          result.theme = event.data;
          result.elapsed = Math.round(performance.now() - result.started);
        }, { once: true });
        if (window.holdBackgroundMatch) result.resume = () => super.postMessage(image);
        else super.postMessage(image);
      }
      terminate() {
        if (this.measurement) this.measurement.done = true;
        super.terminate();
      }
    };
    window.uploadBackground = async (color, width = 32, height = 32, measureFrames = false) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      const bands = Array.isArray(color) ? color : [[color, 1]];
      let left = 0;
      for (const [fill, share] of bands) {
        const bandWidth = Math.round(width * share);
        ctx.fillStyle = fill;
        ctx.fillRect(left, 0, bandWidth, height);
        left += bandWidth;
      }
      const blob = await canvas.convertToBlob();
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'background.png', { type: 'image/png' }));
      const input = document.querySelector('.aw-background-section input[type=file]');
      input.files = transfer.files;
      if (measureFrames) {
        const index = window.backgroundMatches.length;
        await new Promise(resolve => requestAnimationFrame(resolve));
        window.backgroundFrames = new Promise(resolve => {
          const started = performance.now();
          let previous = started;
          let maxGap = 0;
          let framesWhilePending = 0;
          function frame() {
            const now = performance.now();
            maxGap = Math.max(maxGap, now - previous);
            previous = now;
            const match = window.backgroundMatches[index];
            if (match?.done && !document.querySelector('.aw-background-actions button').disabled) {
              resolve({ elapsed: Math.round(now - started), maxGap: Math.round(maxGap), framesWhilePending });
            }
            else {
              if (match && !match.done) framesWhilePending++;
              requestAnimationFrame(frame);
            }
          }
          requestAnimationFrame(frame);
        });
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
  })()`)
  const activeTheme = id => `document.documentElement.dataset.awThemeId === ${JSON.stringify(id)}`
  const backgroundSource = `document.querySelector('.app-shell > [style*="background-image"]')?.style.backgroundImage`
  const noBackground = "!document.querySelector('.app-shell').dataset.background"
  const storedTheme = id => `window.electronAPI.getProjectUIState(${JSON.stringify(themeProject)}).then(state => state.appearance?.themeId === ${JSON.stringify(id)})`
  await run(`window.uploadBackground('rgb(178, 220, 249)')`)
  await until(`${activeTheme('glacier-mist')} && !(${noBackground})`)
  const smallMatchMs = await run('window.backgroundMatches[0].elapsed')

  await run(`window.uploadBackground('rgb(20, 35, 70)', 8192, 4096, true)`)
  await until(activeTheme('cobalt-hour'))
  const largeMatchMs = await run('window.backgroundMatches[1].elapsed')
  assert.ok(Number.isFinite(smallMatchMs) && Number.isFinite(largeMatchMs), 'Both images must match in the packaged Worker')
  console.log(`Background Worker round trip: ${smallMatchMs} ms for 32×32 PNG, ${largeMatchMs} ms for 8192×4096 PNG.`)
  const { elapsed, maxGap, framesWhilePending } = await run('window.backgroundFrames')
  console.log(`Large background upload: ready in ${elapsed} ms, longest frame gap ${maxGap} ms, ${framesWhilePending} frames while matching.`)

  await run(`window.uploadBackground('transparent')`)
  await until(`window.backgroundMatches[2]?.done && !${button('上传图片')}.disabled`)
  assert.equal(await run('window.backgroundMatches[2].theme'), null)
  assert.equal(await run(activeTheme('cobalt-hour')), true, 'A transparent background keeps the active theme')

  const oldBackground = await run(backgroundSource)
  await run(`window.holdBackgroundMatch = true; window.uploadBackground('rgb(178, 220, 249)')`)
  await until('window.backgroundMatches.length === 4')
  assert.equal(await run(backgroundSource), oldBackground, 'Pending matching must keep the previous background visible')
  assert.equal(await run(activeTheme('cobalt-hour')), true, 'Pending matching must keep the previous theme visible')
  await run(`(() => {
    window.appearanceUpdates = [];
    const observer = new MutationObserver(() => {
      const imageChanged = ${backgroundSource} !== ${JSON.stringify(oldBackground)};
      const themeChanged = ${activeTheme('glacier-mist')};
      if (imageChanged || themeChanged) window.appearanceUpdates.push([imageChanged, themeChanged]);
      if (imageChanged && themeChanged) observer.disconnect();
    });
    observer.observe(document.documentElement, { attributes: true, subtree: true, childList: true, attributeFilter: ['style', 'data-aw-theme-id'] });
    window.backgroundMatches[3].resume();
  })()`)
  await until(activeTheme('glacier-mist'))
  assert.deepEqual(await run('window.appearanceUpdates'), [[true, true]], 'The background and matched theme must appear in the same DOM update')

  await run(`window.uploadBackground('rgb(20, 35, 70)')`)
  await until('window.backgroundMatches.length === 5')
  await run(`${paperCard}.click()`)
  await until(`window.backgroundMatches[4].done && ${activeTheme('warm-parchment')} && !${button('上传图片')}.disabled`)

  await run('window.holdBackgroundMatch = false')
  for (const [image, theme] of [
    [[['#dd8e6c', 0.6], ['#2474db', 0.4]], 'terracotta-dawn'],
    [[['#abb763', 0.6], ['#a05abf', 0.4]], 'olive-leaf'],
    ['#631e37', 'mulberry-ember'],
    [[['#e8e8e8', 0.85], ['rgba(255,0,0,0.1)', 0.15]], 'porcelain-gray'],
    ['#404040', 'graphite-noir'],
    ['#142346', 'cobalt-hour'],
  ]) {
    const matchIndex = await run('window.backgroundMatches.length')
    await run(`window.uploadBackground(${JSON.stringify(image)}, 100, 60)`)
    await until(`window.backgroundMatches[${matchIndex}]?.done && !${button('上传图片')}.disabled`)
    assert.equal(await run(`window.backgroundMatches[${matchIndex}].theme`), theme, JSON.stringify(image))
    assert.equal(await run(activeTheme(theme)), true, `Apply the matched theme ${theme}`)
  }
  await until(storedTheme('cobalt-hour'))
  await window.loadURL('qings://app/index.html')
  await until(`${activeTheme('cobalt-hour')} && !(${noBackground})`)
  const createFolder = button('根目录新建文件夹')
  await until(`Boolean(${createFolder})`)
  window.setContentSize(1060, 900)
  await until("document.querySelector('.workbench-sidebar').offsetWidth === 180")
  const narrowLayout = await run(`(() => {
    const row = document.querySelector('.explorer-navigation-row')
    return [row, ...row.querySelectorAll('[role="tab"]'), row.querySelector('.explorer-actions')]
      .map(element => element.getBoundingClientRect().toJSON())
  })()`)
  const [row, firstTab, , lastTab, actions] = narrowLayout
  assert.ok(lastTab.right < actions.left && actions.right <= row.right + 0.5 &&
    Math.abs(firstTab.top + firstTab.height / 2 - actions.top - actions.height / 2) <= 1,
    'Project tabs and file actions must share a row at narrow sidebar width: ' + JSON.stringify(narrowLayout))
  const sendKey = key => run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`)
  await run(`${button('文件')}.focus()`)
  await sendKey('End')
  await until(`document.activeElement === ${button('搜索')} && !${createFolder}`)
  await sendKey('ArrowLeft')
  await until(`document.activeElement === ${button('目录')}`)
  await sendKey('Home')
  await until(`document.activeElement === ${button('文件')} && Boolean(${createFolder})`)
  assert.deepEqual(await run(`Array.from(document.querySelectorAll('.explorer-actions button'), button => button.getAttribute('aria-label'))`),
    ['根目录新建文件', '根目录新建文件夹'])
  await screenshot('file-explorer-sidebar-narrow.png')
  const folderNameInput = 'document.querySelector(\'[role="dialog"] input[aria-label="新建文件夹"]\')'
  await run(`${createFolder}.focus(); ${createFolder}.click()`)
  await until(`Boolean(${folderNameInput}) && document.activeElement === ${folderNameInput}`)
  await sendKey('Escape')
  await until(`!${folderNameInput} && document.activeElement === ${createFolder}`)
  await run(`${createFolder}.click()`)
  await until(`Boolean(${folderNameInput})`)
  const testFolder = '侧栏验证目录'
  await run(`(() => {
    const field = ${folderNameInput}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(testFolder)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await sendKey('Enter')
  await until(`Boolean(${fileRow(testFolder)})`)
  assert.equal((await run(`window.electronAPI.delete(${JSON.stringify('/fiction/' + testFolder)}, ${JSON.stringify(themeProject)})`)).success, true)
  await until(`!${fileRow(testFolder)}`)
  await run(`${button('根目录新建文件')}.focus(); ${button('根目录新建文件')}.click()`)
  await until("document.activeElement.getAttribute('aria-label') === '新建文件'")
  await sendKey('Escape')
  await until(`!${button('取消')}`)
  window.setContentSize(1300, 900)
  await run(`${button('设置')}.click()`)
  await until(`Boolean(${button('清除')})`)
  await run(`${button('清除')}.click()`)
  await until(`${noBackground} && ${activeTheme('cobalt-hour')}`)
  await run(`${button('文稿')}.click()`)
  await until(`Boolean(${expandCompanion})`)
  await assertCompanionUnfocused()
  await run(`${expandCompanion}.click()`)
  await until("!document.querySelector('#workbench-companion').inert")
  await run(`${collapseCompanion}.click()`)
  await until(`document.activeElement === ${expandCompanion}`)
  assert.equal(await run("Boolean(document.querySelector('.writing-page .cm-editor'))"), false)
  const root = fs.realpathSync(project)
  const ref = services.projectRefForRoot(root)
  const input = JSON.stringify(ref)
  const address = '/fiction/第一章.md'
  const header = '---\n# author note\ncustom: preserve\n---\n'
  const original = '第一行\n第二行'
  assert.equal((await run('window.electronAPI.createFile("/fiction", "第一章.md", ' + input + ')')).success, true)
  const vfs = await services.getProjectVfs(root)
  await vfs.edit(address, header + original)
  await until("Boolean(document.querySelector('[role=treeitem][aria-label=\"第一章.md\"]'))")
  await run("document.querySelector('[role=treeitem][aria-label=\"第一章.md\"]').click()")
  await until('(' + editor + ')?.state.sliceDoc() === ' + JSON.stringify(original))
  await screenshot('file-explorer-sidebar.png')
  await assertRendererSecurity(window)
  const sibling = JSON.stringify('/fiction/第二章.md')
  assert.equal((await run('window.electronAPI.createFile("/fiction", "第二章.md", ' + input + ')')).success, true)
  const siblingBefore = await run('window.electronAPI.readManuscript(' + sibling + ',' + input + ')')
  await run('window.electronAPI.saveManuscript(' + sibling + ', "第三行", ' + JSON.stringify(siblingBefore.digest) + ',' + input + ')')
  await until("document.body.innerText.includes('全书 9 字符')")
  assert.equal(await run("document.querySelector('.writing-tools').textContent.includes('另存为…')"), false)
  const file = path.join(root, '第一章.md')
  const mature = '第一行改稿\n第二行保留'
  destination = { canceled: false, filePath: path.join(exported, 'copy.md') }
  await openFileMenu('第一章.md')
  await until('Boolean(' + saveAs + ')')
  await run(`(() => {
    const view = ${editor};
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(mature)} } });
    (${saveAs}).click();
  })()`)
  const saveDeadline = Date.now() + 10000
  while ((!fs.existsSync(destination.filePath) || fs.readFileSync(file, 'utf8') !== header + mature) && Date.now() < saveDeadline) await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(fs.readFileSync(file, 'utf8'), header + mature)
  assert.equal(fs.readFileSync(destination.filePath, 'utf8'), header + mature)
  await until("document.body.innerText.includes('全书 13 字符')")
  assert.equal((await run('window.electronAPI.createFile("/fiction", "附录.md", ' + input + ')')).success, true)
  await run(button('搜索') + '.click()')
  await run(`(() => {
    const search = document.querySelector('[aria-label="搜索文稿"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, '章')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await until(`Boolean(${fileRow('第一章.md')} && ${fileRow('第二章.md')}) && !${fileRow('附录.md')}`)
  assert.equal(await run("Array.from(document.querySelectorAll('[role=treeitem]')).some(row => row.draggable)"), false, 'Search results allow dragging')

  await run(button('文件') + '.click()')
  await until(`Boolean(${fileRow('附录.md')}) && ${fileRow('第二章.md')}.draggable`)
  await run('window.__fileTreeDrag = new DataTransfer()')
  const drag = (name, type) => run(`(() => {
    const row = ${fileRow(name)}
    row.dispatchEvent(new DragEvent('${type}', {
      bubbles: true, cancelable: true, dataTransfer: window.__fileTreeDrag, clientY: row.getBoundingClientRect().top + 1,
    }))
  })()`)
  await drag('第二章.md', 'dragstart')
  await drag('第一章.md', 'dragover')
  await until(`${fileRow('第一章.md')}.style.boxShadow !== ''`)
  await drag('第一章.md', 'drop')
  await until("document.querySelector('[role=treeitem]')?.getAttribute('aria-label') === '第二章.md'")
  const ordered = await vfs.query('/fiction', tx => tx.snapshot('/fiction'))
  assert.deepEqual(ordered.children.map(child => child.name), ['第二章.md', '第一章.md', '附录.md'])
  assert.deepEqual(await run('window.electronAPI.searchManuscripts(".", ' + input + ')'), { results: [], complete: true })
  await verifyContextMenu(window, '[data-tree-path="/fiction/第一章.md"]', '.file-tree-scroll')
  const { chain } = await run('window.electronAPI.plotSketchCreateChain(' + input + ', {title:"主线"})')
  await run('window.electronAPI.plotSketchCreate(' + input + ', {chainId:' + JSON.stringify(chain.id) + ', title:"别离", content:"草图正文", type:"设定"})')
  assert.equal(await run("Boolean(document.querySelector('button[aria-label^=\"选择剧情链\"]'))"), false)
  assert.equal(await run("'setManuscriptRelated' in window.electronAPI"), false)
  assert.equal(await run('(' + editor + ').state.sliceDoc()'), mature)
  await screenshot('vfs-writing.png')
  destination = { canceled: false, filePath: path.join(exported, 'sibling.md') }
  await openFileMenu('第二章.md')
  await until('Boolean(' + saveAs + ')')
  await run('(' + saveAs + ').click()')
  const exportDeadline = Date.now() + 10000
  while (!fs.existsSync(destination.filePath) && Date.now() < exportDeadline) await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(fs.readFileSync(destination.filePath, 'utf8'), (await vfs.read(JSON.parse(sibling))).text)
  assert.equal(fs.existsSync(path.join(exported, '.Qings')), false)
  assert.equal(await run('(' + editor + ').state.sliceDoc()'), mature)
  const sketch = await run('window.electronAPI.plotSketchSearch(' + input + ', {query:"草图正文"})')
  assert.deepEqual(sketch.ids, ['/sketch/主线/别离.md'])

  const sketchEditor = "document.querySelector('.plot-sketch-editor .cm-content')?.cmTile?.root?.view"
  const memoryEditor = "document.querySelector('.memory-workspace .cm-content')?.cmTile?.root?.view"
  const skillEditor = "document.querySelector('.aw-skill-workspace .cm-content')?.cmTile?.root?.view"
  const memoryAddress = '/memory/背景资料.md'
  const skillAddress = '/skill/custom-skill-creator/SKILL.md'
  const viewStates = '(await window.electronAPI.getProjectUIState(' + input + ')).editorViewStates'
  const persistedColumn = address => '(async () => ' + viewStates + '?.[' + JSON.stringify(address) + ']?.state.headColumn)()'
  const setCaret = (editorView, column, line = 1) => run('(() => { const view = ' + editorView + '; view.dispatch({ selection: { anchor: view.state.doc.line(' + line + ').from + ' + column + ' } }) })()')
  await run('window.electronAPI.editMemory(' + input + ', ' + JSON.stringify([{ path: memoryAddress, digest: null, content: '记忆正文' }]) + ')')
  await setCaret(editor, 1)
  await run(button('剧情草图') + '.click()')
  await until(persistedColumn(address) + '.then(column => column === 1)')
  await until("Boolean(document.querySelector('.plot-card-content'))")
  await verifyContextMenu(window, '.plot-card-content', '.plot-sketch-list')
  await run("document.querySelector('.plot-card-content').click()")
  await until('(' + sketchEditor + ')?.state.sliceDoc() === "草图正文"')
  const sketchFile = path.join(project, '.Qings', 'vfs', sketch.ids[0])
  const reader = fs.openSync(sketchFile, 'r')
  try {
    await run('(' + sketchEditor + ').dispatch({changes:{from:4,insert:"已保存"}})')
    await until('window.electronAPI.plotSketchSearch(' + input + ', {query:"草图正文已保存"}).then(result => result.ids.length === 1)')
    assert.ok(fs.readFileSync(sketchFile, 'utf8').includes('草图正文已保存'))
    assert.ok(!fs.readFileSync(reader, 'utf8').includes('已保存'))
  } finally { fs.closeSync(reader) }
  await setCaret(sketchEditor, 2)
  await run(button('作品长期记忆') + '.click()')
  await until('(' + memoryEditor + ')?.state.sliceDoc() === "记忆正文"')
  await until(persistedColumn(sketch.ids[0]) + '.then(column => column === 2)')
  await run(button('剧情草图') + '.click()')
  await until('(' + sketchEditor + ')?.state.selection.main.head === 2')
  const titleInput = "document.querySelector('input[aria-label=\"草图标题\"]')"
  const renameSketch = title => run(`(() => {
    const input = ${titleInput}
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(title)})
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })()`)
  const readSketch = address => `window.electronAPI.plotSketchRead(${input}, ${JSON.stringify(address)})`
  const readSketchDraft = address => `window.electronAPI.readEditorDraft(${input}, ${JSON.stringify(address)})`
  const firstRename = '/sketch/主线/重逢.md'
  const secondRename = '/sketch/主线/再会.md'
  await run(`window.sketchBeforeRename = ${sketchEditor}; window.titleBeforeRename = ${titleInput}`)
  holdSketchUpdate = true
  await renameSketch('重逢')
  await until(`window.electronAPI.plotSketchList(${input}).then(result => result.sketches.some(item => item.id === ${JSON.stringify(firstRename)}))`)
  // Give the renderer a frame to apply the library notification while the reply is held.
  await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
  try {
    assert.equal(await run(`(${sketchEditor}) === window.sketchBeforeRename && document.activeElement === window.titleBeforeRename`), true,
      'The editor and title focus must survive a rename before its save reply arrives')
    await renameSketch('再会')
    await run(`(${sketchEditor}).dispatch({changes:{from:7,insert:"，继续写"}})`)
  } finally {
    releaseSketchUpdate?.()
  }
  await until(`${readSketch(secondRename)}.then(result => result.content === "草图正文已保存，继续写").catch(() => false)`)
  await until(`${readSketchDraft(secondRename)}.then(draft => draft === null)`)
  assert.equal(await run(`(${sketchEditor}) === window.sketchBeforeRename && (${sketchEditor}).state.selection.main.head === 2 && document.activeElement === window.titleBeforeRename`), true,
    'Consecutive saves must preserve the editor instance, caret and title focus')
  const listAfterRename = await run(`window.electronAPI.plotSketchList(${input})`)
  assert.deepEqual(listAfterRename.chains.find(item => item.id === chain.id).sketchIds, [secondRename])
  assert.equal(await run(readSketchDraft(sketch.ids[0])), null)
  await until(persistedColumn(secondRename) + '.then(column => column === 2)')

  await run(`window.electronAPI.plotSketchCreate(${input}, {chainId:${JSON.stringify(chain.id)}, title:"已占用", content:"另一张草图"})`)
  await renameSketch('已占用')
  await until(`${titleInput}?.getAttribute('aria-invalid') === 'true'`)
  assert.equal(await run(`${readSketchDraft(secondRename)}.then(raw => JSON.parse(raw).value.title)`), '已占用')
  assert.equal(await run(`${titleInput}.value === '已占用' && (${sketchEditor}) === window.sketchBeforeRename`), true)
  await renameSketch('再会')
  await until(`${titleInput}?.getAttribute('aria-invalid') === 'false'`)
  await run(`(${sketchEditor}).contentDOM.dispatchEvent(new KeyboardEvent('keydown', {key:'z', ctrlKey:true, bubbles:true, cancelable:true}))`)
  await until(`(${sketchEditor}).state.sliceDoc() === "草图正文已保存"`)
  await until(`${readSketch(secondRename)}.then(result => result.content === "草图正文已保存")`)

  await run(`window.electronAPI.plotSketchCreateChain(${input}, {title:'支线'})`)
  const chainRows = "Array.from(document.querySelectorAll('.plot-chain-row'))"
  const chainRow = title => `${chainRows}.find(row => row.querySelector('button span')?.textContent === ${JSON.stringify(title)})`
  await until(`Boolean(${chainRow('支线')})`)
  await run(`${chainRow('主线')}.querySelector('button').click()`)
  const sketchCards = "Array.from(document.querySelectorAll('.plot-sketch-list .plot-card'))"
  const sketchCard = title => `${sketchCards}.find(card => card.querySelector('.plot-card-title').textContent === ${JSON.stringify(title)})`
  await until(`${sketchCards}.length === 2 && ${sketchCard('已占用')}.draggable`)
  const dragBefore = async (source, target, ready) => {
    const calls = plotListCalls
    holdPlotOrder = true
    await run(`${source}.dispatchEvent(new DragEvent('dragstart', {bubbles:true, cancelable:true, dataTransfer:new DataTransfer()}))`)
    await run(`(() => {
      const target = ${target}
      target.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:new DataTransfer(), clientY:target.getBoundingClientRect().top + 1}))
    })()`)
    await until(ready)
    assert.equal(plotListCalls, calls, 'Plot reordering must update the UI from its notification without reloading the library')
    assert.equal(typeof releasePlotOrder, 'function', 'The renderer must show the new order before the commit reply is released')
    releasePlotOrder()
    releasePlotOrder = undefined
  }
  await dragBefore(chainRow('支线'), chainRow('主线'), `${chainRows}[0] === ${chainRow('支线')}`)
  await dragBefore(sketchCard('已占用'), sketchCard('再会'), `${sketchCards}[0] === ${sketchCard('已占用')}`)

  await run(button('作品长期记忆') + '.click()')
  await until('(' + memoryEditor + ')?.state.sliceDoc() === "记忆正文"')
  await setCaret(memoryEditor, 3)
  await run(button('Skill 管理') + '.click()')
  await until(persistedColumn(memoryAddress) + '.then(column => column === 3)')
  await until("document.querySelector('[aria-label=\"Skill 正文\"] h1')?.textContent === '创建与改进 Skill'")
  assert.equal(await run(`Boolean((${skillEditor}) || document.querySelector('[aria-label="Skill 文件"]') || ${button('删除此资料')})`), false,
    'A single-file Skill opens in reading mode with a static filename')
  const skillReadingLayout = `(() => {
    const article = document.querySelector('.skill-reading')
    const fileBar = document.querySelector('.skill-file-bar').getBoundingClientRect()
    const body = article.getBoundingClientRect()
    return Math.abs(body.left - fileBar.left) < 1 && Math.abs(body.right - fileBar.right) < 1 &&
      article.scrollWidth <= article.clientWidth
  })()`
  assert.equal(await run(skillReadingLayout), true, 'Skill text must use the full width of the file bar on a wide window')
  await screenshot('vfs-skill-reading.png')
  const [wideWidth, windowHeight] = window.getContentSize()
  window.setContentSize(760, windowHeight)
  await until('window.innerWidth < 800')
  assert.equal(await run(skillReadingLayout), true, 'Skill text and tables must stay within the content pane on a narrow window')
  window.setContentSize(wideWidth, windowHeight)
  await until('window.innerWidth > 1000')
  await run(button('编辑') + '.click()')
  await until("Boolean((" + skillEditor + ")?.state.doc.length)")
  const readSkill = () => run(`window.electronAPI.readSkillDocument(${JSON.stringify(skillAddress)}, ${input})`)
  const originalSkill = await readSkill()
  const originalSkillLineBreak = originalSkill.content.match(/\r\n|\n|\r/)?.[0] ?? '\n'
  const skillDescription = '用于验证 Skill 说明与正文一同保存'
  const skillTail = '\n\n| 名称 | 状态 |\n| --- | --- |\n| 示例 | 可用 |\n\n```text\n验证代码块\n```'
  await run(`(() => {
    const field = document.querySelector('.aw-skill-workspace textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(skillDescription)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
    const view = ${skillEditor}
    view.dispatch({ changes: { from: view.state.doc.length, insert: ${JSON.stringify(skillTail)} } })
  })()`)
  await run(button('完成编辑') + '.click()')
  await until("document.querySelector('.skill-description-content')?.textContent === " + JSON.stringify(skillDescription) +
    " && [...document.querySelectorAll('.skill-reading table')].some(table => table.textContent.includes('示例'))" +
    " && [...document.querySelectorAll('.skill-reading pre')].some(block => block.textContent.includes('验证代码块'))")
  const savedSkill = await readSkill()
  assert.equal(savedSkill.description, skillDescription)
  assert.equal(savedSkill.content.trimEnd(), originalSkill.content + skillTail.replaceAll('\n', originalSkillLineBreak), 'Skill edits must preserve existing text and use its line endings for new lines')

  const openAddReference = async () => {
    await run(button('Skill 管理操作') + '.click()')
    await run(button('添加资料') + '.click()')
  }
  await openAddReference()
  const setReferenceName = value => run(`(() => {
    const field = document.querySelector('[aria-label="资料文件名"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const addReferenceError = `document.querySelector('.aw-toast[role="alert"]')?.textContent`
  const referenceName = 'ui-verification.md'
  for (const invalid of ['nested/' + referenceName, 'nested\\' + referenceName, 'ui-verification.txt']) {
    await setReferenceName(invalid)
    await run(button('添加') + '.click()')
    await until(addReferenceError + "?.includes('以 .md 结尾的文件名')")
  }
  const referencePath = 'references/' + referenceName
  const referenceAddress = '/skill/custom-skill-creator/' + referencePath
  await setReferenceName(referenceName)
  await run(button('添加') + '.click()')
  await until(`${button('Skill 文件')}?.textContent.includes(${JSON.stringify(referencePath)}) && document.querySelector('.skill-reading')?.textContent === '文件为空'`)
  assert.equal(await vfs.exist(referenceAddress), true)
  assert.equal(await vfs.exist('/skill/custom-skill-creator/' + referenceName), false)
  await openAddReference()
  await setReferenceName(referenceName)
  await run(button('添加') + '.click()')
  await until(addReferenceError + "?.includes('同名资料已存在')")
  await run(button('取消') + '.click()')
  await run(button('Skill 文件') + '.click()')
  const selectSkillFile = name => run(`[...document.querySelectorAll('[role="option"]')].find(node => node.textContent.trim() === ${JSON.stringify(name)}).click()`)
  await selectSkillFile('SKILL.md')
  await until("Boolean(document.querySelector('[aria-label=\"Skill 正文\"] table'))")
  await run(button('Skill 文件') + '.click()')
  await selectSkillFile(referencePath)
  await until("Boolean(document.querySelector('[aria-label=\"资料正文\"]'))")
  await run(button('删除此资料') + '.click()')
  await until("document.querySelector('[role=alertdialog]')?.textContent.includes(" + JSON.stringify(referencePath) + ')')
  await run(button('确认删除') + '.click()')
  await until(`!${button('Skill 文件')} && Boolean(document.querySelector('[aria-label="Skill 正文"] h1'))`)
  assert.equal(await vfs.exist(referenceAddress), false)

  await run(button('编辑') + '.click()')
  await until("Boolean((" + skillEditor + ")?.state.doc.length)")
  await setCaret(skillEditor, 2, 2)
  await run(button('作品长期记忆') + '.click()')
  await until('(' + memoryEditor + ')?.state.selection.main.head === 3')
  await until(persistedColumn(skillAddress) + '.then(column => column === 2)')

  await run(button('Skill 管理') + '.click()')
  const skillRefresh = button('刷新')
  await until(`${skillRefresh} && !${skillRefresh}.disabled && Boolean(document.querySelector('.skill-reading table'))`)
  const openSkillRefresh = async () => {
    await run(skillRefresh + '.click()')
    await until("document.querySelector('[role=alertdialog] .aw-dialog-body')?.textContent.trim() === '重新加载并更新内置 Skill'")
  }
  await openSkillRefresh()
  await run("Promise.all(document.querySelector('.aw-dialog-backdrop').getAnimations({ subtree: true }).map(animation => animation.finished))")
  await screenshot('vfs-skill-refresh.png')
  await run(button('取消') + '.click()')
  await until("!document.querySelector('[role=alertdialog]')")
  assert.equal((await readSkill()).digest, savedSkill.digest, 'Cancelling the refresh must preserve the project Skill')

  rejectBundledSkillUpdate = true
  await openSkillRefresh()
  await run(button('确认更新') + '.click()')
  await until(`document.querySelector('.aw-toast[role=alert]')?.textContent.includes('更新应用 Skill 失败') && !${skillRefresh}.disabled`)
  assert.equal((await readSkill()).digest, savedSkill.digest, 'A failed update must preserve the project Skill')

  rejectBundledSkillUpdate = false
  await openSkillRefresh()
  await run(button('确认更新') + '.click()')
  await until(`document.body.innerText.includes('应用 Skill 已更新') &&
    document.querySelector('.aw-skill-row[data-selected="true"]')?.textContent.includes('custom-skill-creator') &&
    !document.querySelector('.aw-skill-row[data-selected="true"]')?.textContent.includes(${JSON.stringify(skillDescription)}) &&
    document.querySelector('.skill-reading h1')?.textContent === '创建与改进 Skill' &&
    ![...document.querySelectorAll('.skill-reading pre')].some(block => block.textContent.includes('验证代码块'))`)
  assert.notEqual((await readSkill()).digest, savedSkill.digest, 'Confirming the refresh must restore the bundled Skill')

  await run(button('文稿') + '.click()')
  await until('(' + editor + ')?.state.sliceDoc() === ' + JSON.stringify(mature))
  const write = services.createProjectTools({
    rootPath: root,
    resourceAccess: { workspace: 'write' },
    sendResourceChanged: change => services.publishProjectResourceChanged(window.webContents, ref, change),
  }).find(tool => tool.name === 'write')
  const activePath = JSON.stringify(address)
  const saved = await run(`window.electronAPI.readManuscript(${activePath}, ${input})`)
  const draft = { content: mature + '\n未保存的修改', baseline: mature, digest: saved.digest, editRevision: 1 }
  await run(`window.electronAPI.saveManuscriptDraft(${activePath}, ${JSON.stringify(draft)}, ${input})`)
  await run(`(() => {
    const view = ${editor}
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(draft.content)} } })
  })()`)
  const directory = await vfs.query('/fiction', tx => tx.snapshot('/fiction'))
  const children = directory.children.filter(child => child.name !== '第一章.md')
  const result = await write.execute('remove-chapter', {
    path: '/fiction', mode: 'overwrite', content: '---\nchildren: ' + JSON.stringify(children) + '\n---\n',
  })
  assert.equal(result.details.receipt.ok, true)
  assert.equal(await vfs.exist(address), false)
  await until(`!${fileRow('第一章.md')} && !(${editor}) && document.body.innerText.includes('选择或新建文稿')`)
  assert.equal(await run("Boolean(document.querySelector('.writing-conflict'))"), false)
  await run(`${fileRow('第二章.md')}.click()`)
  await until(`(${editor})?.state.sliceDoc() === '第三行'`)
  await until(`window.electronAPI.readManuscriptDraft(${activePath}, ${input}).then(draft => draft === null)`)

  window.webContents.send('manuscript:closeRequested')
  const closeDeadline = Date.now() + 10000
  while (closeSender === undefined && Date.now() < closeDeadline) await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(closeSender, window.webContents.id, 'Pending editor view states prevented the window from closing')
  console.log('Verified built Electron renderer and preload: theme, VFS editing, Skill reading and bundled refresh, Agent deletion of the active manuscript, search and sorting, view and caret restore, and window close.')
}
main().then(() => {
  window?.destroy()
  app.quit()
}, error => {
  console.error(error)
  window?.destroy()
  app.exit(1)
})
