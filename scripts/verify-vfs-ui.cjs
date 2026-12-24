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
  let mountedRef
  let closeSender
  let updateDownloads = 0
  let rejectBundledSkillUpdate = false
  let rejectSidebarSearch = false
  let sidebarSearches = 0
  let fictionTreeReads = 0
  let failNextCount = false
  globalThis.__vfsUI = {
    getPath: () => profile, getAppPath: () => process.cwd(),
    handle(channel, handler) {
      ipcMain.handle(channel, async (event, ...args) => {
        if (channel === 'app:downloadUpdate') {
          updateDownloads++
          const progress = { ...update, downloadProgress: 37 }
          event.sender.send('app:updateStateChanged', progress)
          return progress
        }
        if (channel === 'fs:getDirectoryTree' && args[1] === '/fiction') fictionTreeReads++
        if (channel === 'manuscript:statistics' && failNextCount) {
          failNextCount = false
          throw new Error('模拟统计失败')
        }
        if (channel === 'skill:updateBundled' && rejectBundledSkillUpdate) throw new Error('模拟 Skill 更新失败')
        if (channel === 'manuscript:search') {
          sidebarSearches++
          if (rejectSidebarSearch) throw new Error('模拟检索失败')
        }
        const result = await handler(event, ...args)
        if (channel === 'project:setCurrentPath') mountedRef = result
        return result
      })
    },
    saveDialog: () => destination,
    completeClose: senderId => { closeSender = senderId },
  }
  const registrations = [
    ['app', 'registerAppHandlers'], ['project', 'registerProjectHandlers'], ['files', 'registerFileHandlers'],
    ['manuscripts', 'registerManuscriptHandlers'], ['settings', 'registerSettingsHandlers'],
    ['skills', 'registerSkillHandlers'], ['sessions', 'registerSessionHandlers'],
  ]
  const services = await loadPiFixture([
    "export { getProjectVfs, changeResources } from './src/main/project/project-vfs'",
    "export { publishProjectResourceChanged } from './src/main/desktop/project-context'",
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
  const run = source => window.webContents.executeJavaScript(source, true).catch(error => {
    throw new Error('Renderer script failed: ' + source.slice(0, 320), { cause: error })
  })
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
    // Let the offscreen compositor finish the previous resize and surface transitions.
    await run('new Promise(resolve => setTimeout(resolve, 220))')
    await run("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))")
    fs.writeFileSync(path.join(output, name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG())
  }
  const sendKey = key => run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`)
  const editor = "document.querySelector('.writing-page .cm-content')?.cmTile?.root?.view"
  const fileRow = name => `document.querySelector('[role=treeitem][aria-label="${name}"]')`
  const activeExplorer = 'document.querySelector(".workbench-sidebar > div:not([hidden]) .file-explorer")'
  const verifyNavigationHover = async (name, selected = false) => {
    await until(`${fileRow(name)}?.getClientRects().length > 0 && ${fileRow(name)}.getAttribute('aria-selected') === '${selected}'`)
    const row = `[role=treeitem][aria-label="${name}"]`
    const rail = '.app-rail [aria-label="设置"]'
    const client = window.webContents.debugger
    client.attach()
    try {
      await client.sendCommand('DOM.enable')
      await client.sendCommand('CSS.enable')
      const { root: { nodeId: documentId } } = await client.sendCommand('DOM.getDocument')
      const style = selector => run(`(() => {
        const item = document.querySelector(${JSON.stringify(selector)})
        const { backgroundColor, borderRadius, color } = getComputedStyle(item)
        const label = item.querySelector('.file-tree-row-label')
        return { backgroundColor, borderRadius, color, label: label && getComputedStyle(label).color,
          icon: getComputedStyle(item.querySelector('svg')).stroke }
      })()`)
      const hover = async selector => {
        const { nodeId } = await client.sendCommand('DOM.querySelector', { nodeId: documentId, selector })
        await client.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] })
        await run(`Promise.all(document.querySelector(${JSON.stringify(selector)}).getAnimations({ subtree: true })
          .filter(animation => animation instanceof CSSTransition).map(animation => animation.finished)).then(() => true)`)
        const appearance = await style(selector)
        await client.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
        return appearance
      }
      const before = await style(row)
      const hovered = await hover(row)
      const arrow = row + ' .file-tree-row-icon--folder'
      const hasArrow = await run(`Boolean(document.querySelector(${JSON.stringify(arrow)}))`)
      assert.equal(await run(`${fileRow(name)}.querySelectorAll('button').length`), hasArrow ? 1 : 0, 'File operations use the context menu')
      if (hasArrow) {
        const arrowBefore = await style(arrow)
        assert.equal((await hover(arrow)).backgroundColor, arrowBefore.backgroundColor, 'The directory arrow must share the row highlight')
      }
      if (selected) {
        assert.deepEqual(hovered, before, 'Hover must preserve the selected file appearance')
        return
      }
      const railBefore = await style(rail)
      const railHovered = await hover(rail)
      assert.notEqual(hovered.backgroundColor, before.backgroundColor, `${name}: hover must highlight the row background`)
      assert.notEqual(hovered.label, before.label, `${name}: hover must highlight the row label`)
      assert.notEqual(railHovered.icon, railBefore.icon, 'Hover must highlight the navigation icon')
      assert.equal(hovered.backgroundColor, railHovered.backgroundColor)
      assert.equal(hovered.borderRadius, railHovered.borderRadius)
      assert.equal(hovered.label, railHovered.icon)
      assert.equal(hovered.icon, railHovered.icon)
      return railHovered
    } finally { client.detach() }
  }
  const explorerSearch = `${activeExplorer}.querySelector('.explorer-search')`
  const searchField = `${explorerSearch}.querySelector('input')`
  const searchHit = address => `${activeExplorer}.querySelector('.explorer-search-hit[data-source=${JSON.stringify(address)}]')`
  const openSearch = async () => {
    assert.equal(await run(`${activeExplorer}.querySelector('[role=tab]') === null`), true)
    await run(`${searchField}.focus()`)
    await until(`Boolean(${searchField})`)
    assert.equal(await run(`${explorerSearch}.querySelector('input[type=checkbox]') === null`), true, 'Content search must have no checkbox')
  }
  const setSearch = query => run(`(() => {
    const field = ${searchField}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(query)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const noSearchMatches = `${activeExplorer}.querySelector('.file-tree-scroll').textContent.includes('没有匹配结果')`
  const projectActions = `Array.from(${activeExplorer}.querySelectorAll('.explorer-project-row button'), node => node.getAttribute('aria-label'))`
  const openFileMenu = name => run(`${fileRow(name)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`)
  const saveAs = "Array.from(document.querySelectorAll('[role=menu] button')).find(node => node.textContent.trim() === '另存为…')"
  await until("document.body.innerText.includes('选择或新建正文')")
  assert.deepEqual(await run(`Array.from(document.querySelectorAll('.app-rail-group:first-child button'),
    node => node.getAttribute('aria-label'))`),
    ['文稿', '幕后企划', '作品长期记忆', 'Skill 管理', '写作助手'])
  assert.deepEqual(await run(projectActions), ['修改项目名', '切换项目'])
  const clickCurrentTab = async expanded => {
    const current = 'document.querySelector(".app-rail [aria-current=page]")'
    const label = await run(current + '.getAttribute("aria-label")')
    await run(current + '.click()')
    await until(`${current}.ariaExpanded === "${expanded}" && document.querySelector('.workbench-sidebar').hidden === ${!expanded}`)
    assert.equal(await run(current + '.getAttribute("aria-label")'), label)
  }
  const expandCompanion = button('展开右侧边栏')
  const collapseCompanion = button('收起右侧边栏')
  const assertCompanionUnfocused = async () => {
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
    assert.equal(await run(`Boolean(${expandCompanion}) && document.activeElement !== ${expandCompanion}`), true, 'Mounting with the sidebar collapsed must not focus its expand button')
  }
  await assertCompanionUnfocused()
  await screenshot('writing-start.png')
  const updateButton = "document.querySelector('.app-rail [aria-label=更新]')"
  const captureUpdate = async name => {
    await run('new Promise(resolve => setTimeout(resolve, 220))')
    const bounds = await run(`(() => {
      const button = document.querySelector('.app-rail-group:last-child > :first-child')
      const { x, y, width, height } = button.getBoundingClientRect()
      return { x: Math.round(x) - 6, y: Math.round(y) - 6, width: width + 12, height: height + 12 }
    })()`)
    fs.writeFileSync(path.join(output, 'app-update-rail-' + name + '.png'), (await window.webContents.capturePage(bounds)).toPNG())
  }
  assert.equal(await run(updateButton), null)
  const update = { supported: true, checked: true, availableVersion: '0.0.999', readyVersion: null, downloadProgress: null }
  window.webContents.send('app:updateStateChanged', update)
  await until(`${updateButton}?.nextElementSibling?.getAttribute('aria-label') === '设置'`)
  assert.equal(await run('document.querySelector("aside[role=status], [role=dialog], [role=alert]")'), null, 'A new version should only add the rail button')
  await captureUpdate('available')
  await run(updateButton + '.click()')
  await until('document.querySelector(".app-rail [role=progressbar]")?.ariaValueNow === "37"')
  assert.equal(updateDownloads, 1)
  assert.equal(await run('document.querySelector("[data-testid=app-update-panel]")'), null)
  assert.equal(await run(button('文稿') + '.ariaCurrent'), 'page')
  await captureUpdate('progress')
  window.webContents.send('app:updateStateChanged', { ...update, readyVersion: update.availableVersion })
  await until('Boolean(document.querySelector(".app-rail [aria-label=保存并重启更新]"))')
  await captureUpdate('ready')
  window.webContents.send('app:updateStateChanged', { ...update, availableVersion: null })
  await until('document.querySelector(".app-rail-group:last-child").childElementCount === 1')
  await until(`${button('文稿')}.ariaExpanded === "true"`)
  await run(`${button('新建正文')}.click()`)
  await until("document.activeElement.getAttribute('aria-label') === '新建文件'")
  await sendKey('Escape')
  await until(`!${button('取消')}`)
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
  await run(`${button('深色')}.click()`)
  await until("document.querySelectorAll('.aw-theme-card').length === 13")
  assert.equal(await run("Boolean(document.querySelector('.aw-theme-preview[data-aw-theme=light]'))"), false)
  await run(`${button('全部')}.click()`)
  await until("document.querySelectorAll('.aw-theme-card').length === 26")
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
  const themeProject = mountedRef
  await until(`window.electronAPI.getProjectUIState(${JSON.stringify(themeProject)}).then(state => state.appearance?.themeId === 'ia-dark')`)
  await window.loadURL('qings://app/index.html')
  await until("document.body.innerText.includes('选择或新建正文') && getComputedStyle(document.documentElement).colorScheme === 'dark'")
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
      const bands = color === 'night' ? [] : Array.isArray(color) ? color : [[color, 1]];
      let left = 0;
      for (const [fill, share] of bands) {
        const bandWidth = Math.round(width * share);
        ctx.fillStyle = fill;
        ctx.fillRect(left, 0, bandWidth, height);
        left += bandWidth;
      }
      if (color === 'night') {
        const sky = ctx.createLinearGradient(0, 0, 0, height)
        ;['#142346','#34568e','#f6af99','#243f73','#0b1834'].forEach((stop, i) => sky.addColorStop(i / 4, stop))
        ctx.fillStyle = sky
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = '#ffead2'
        ctx.beginPath()
        ctx.arc(width * 0.7, height * 0.4, height * 0.08, 0, 2 * Math.PI)
        ctx.fill()
        for (const [index, shade] of ['#496493','#294575','#142346'].entries()) {
          ctx.fillStyle = shade
          for (let x = 0; x < width; x++) {
            const ridge = 0.54 + index * 0.13 + Math.sin(x / 100 + index * 2) * 0.1 + Math.sin(x / 32) * 0.03
            ctx.fillRect(x, height * ridge, 1, height)
          }
        }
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
  const follow = button('主题跟随背景')
  assert.equal(await run(`${follow}.getAttribute('aria-checked')`), 'false', 'Manual selection must persistently disable following')
  await run(`${follow}.click()`)
  await until(`${follow}.getAttribute('aria-checked') === 'true'`)
  await run(`window.uploadBackground('rgb(178, 220, 249)')`)
  await until(`${activeTheme('glacier-mist')} && !(${noBackground})`)
  const smallMatchMs = await run('window.backgroundMatches[0].elapsed')
  assert.equal(await run(`${button('均衡')}.getAttribute('aria-pressed') === 'true' && !document.querySelector('.aw-fine-settings')`), true)
  assert.equal(await run("document.querySelector('.aw-background-sample').innerText.includes('潮声')"), true)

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
  assert.equal(await run(`${follow}.getAttribute('aria-checked')`), 'false')
  await run(`${button('细调')}.click()`)
  await until(`Boolean(${button('重新匹配')})`)
  await run(`${button('重新匹配')}.click()`)
  await until(activeTheme('cobalt-hour'))
  assert.equal(await run(`${follow}.getAttribute('aria-checked')`), 'false', 'One-shot match preserves manual mode')
  await run(`${paperCard}.click()`)
  const countBeforeManual = await run('window.backgroundMatches.length')
  const previousImage = await run(backgroundSource)
  await run("window.uploadBackground('night', 1200, 720)")
  await until(`${backgroundSource} !== ${JSON.stringify(previousImage)} && !${button('上传图片')}.disabled && ${activeTheme('warm-parchment')}`)
  assert.equal(await run('window.backgroundMatches.length'), countBeforeManual, 'Manual mode skips matching on upload')
  await run(`${follow}.click()`)
  await until(activeTheme('cobalt-hour'))
  for (const [label, blur] of [['专注',18],['通透',3],['均衡',9]]) {
    await run(`${button(label)}.click()`)
    await until(`getComputedStyle(document.querySelector('.workbench-main')).backdropFilter === 'blur(${blur}px)'`)
    await until(`(() => {
      const preview = document.querySelector('.aw-preview-window')
      const filter = getComputedStyle(preview.querySelector('.aw-background-sample > span:nth-child(2)')).backdropFilter
      return Math.abs(parseFloat(filter.slice(5)) - ${blur} * preview.getBoundingClientRect().width / innerWidth) < 0.01
    })()`)
  }
  await screenshot('theme-background-controls.png')
  await run(`${button('细调')}.click()`)
  await screenshot('theme-background.png')
  await run(`${button('细调')}.click()`)
  window.setContentSize(600, 800)
  const previewFits = `(() => {
    const { width, height } = document.querySelector('.aw-preview-window').getBoundingClientRect()
    return Math.abs(width / height - innerWidth / innerHeight) < 0.001
  })()`
  await until(`innerWidth === 600 && ${previewFits}`)
  assert.equal(await run("Array.from(document.querySelectorAll('.aw-background-section,.aw-fine-settings,.aw-background-options')).every(node => node.scrollWidth <= node.clientWidth + 1)"), true)
  await screenshot('theme-background-narrow.png')
  window.setContentSize(1300, 900)
  await until(`innerWidth === 1300 && ${previewFits}`)
  const slide = (label, value) => run(`(() => {
    const slider = document.querySelector('input[aria-label="${label}"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '${value}')
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await slide('图片缩放', 1.5)
  await run(`${button('移动背景图片')}.focus()`)
  await sendKey('ArrowLeft')
  await until("document.querySelector('.aw-background-image').style.backgroundPosition === '52% 50%'")
  const cropMatches = `['transform', 'backgroundPosition', 'transformOrigin'].every(key => document.querySelector('.aw-background-image').style[key] === document.querySelector('.app-shell > [style*=background-image]').style[key])`
  assert.equal(await run(cropMatches), true)
  const point = await run(`(() => {
    const rect = ${button('移动背景图片')}.getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  const pointer = window.webContents.debugger
  pointer.attach()
  try {
    const end = { x: point.x + 30, y: point.y - 15 }
    await pointer.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
    await pointer.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, button: 'left', buttons: 1 })
    await pointer.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 })
  } finally {
    pointer.detach()
  }
  await until("parseFloat(document.querySelector('.aw-background-image').style.backgroundPositionX) < 52 && parseFloat(document.querySelector('.aw-background-image').style.backgroundPositionY) > 50")
  assert.equal(await run(cropMatches), true)
  await run(`${button('恢复居中')}.click()`)
  await until("document.querySelector('.aw-background-image').style.backgroundPosition === '50% 50%' && !document.querySelector('.aw-background-image').style.transform")
  await run(`${button('包含')}.click()`)
  await until("document.querySelector('.aw-background-image').style.backgroundSize === 'contain'")
  await run(`${button('平铺')}.click()`)
  await until("Math.abs(parseFloat(document.querySelector('.aw-background-image').style.backgroundSize) - 1200 * document.querySelector('.aw-preview-window').getBoundingClientRect().width / innerWidth) < 0.1")
  await run(`${button('铺满')}.click()`)
  await slide('背景强度', 0.83)
  await slide('背景模糊', 7)
  await slide('界面透明度', 61)
  await until("document.querySelector('.aw-background-image').style.opacity === '0.83' && document.querySelector('.app-shell > [style*=background-image]').style.opacity === '0.83'")
  await run(`(async () => {
    const canvas = new OffscreenCanvas(100, 60)
    const context = canvas.getContext('2d')
    context.fillStyle = '#631e37'
    context.fillRect(0, 0, 100, 60)
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([await canvas.convertToBlob()], 'drop.png', {type:'image/png'}))
    document.querySelector('.aw-background-section').dispatchEvent(new DragEvent('drop', {dataTransfer, bubbles:true}))
  })()`)
  await until(activeTheme('mulberry-ember'))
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
  await slide('图片缩放', 1.4)
  await until(`window.electronAPI.getProjectUIState(${JSON.stringify(themeProject)}).then(state => state.appearance?.bgZoom === 1.4)`)
  await window.loadURL('qings://app/index.html')
  await until(`${activeTheme('cobalt-hour')} && !(${noBackground})`)
  await until("document.querySelector('.app-shell > [style*=background-image]').style.opacity === '0.83'")
  await until("document.querySelector('.app-shell > [style*=background-image]').style.transform === 'scale(1.4)' && getComputedStyle(document.querySelector('.workbench-main')).backdropFilter === 'blur(7px)' && getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--aw-transparency') === '61%'")
  const createFolder = button('根目录新建文件夹')
  await until(`Boolean(${createFolder})`)
  assert.equal(await run(`getComputedStyle(${activeExplorer}.querySelector('.explorer-header')).backgroundColor`), 'rgba(0, 0, 0, 0)',
    'The header shares the file tree surface when a background image is present')
  window.setContentSize(1060, 900)
  await until("document.querySelector('.workbench-sidebar').offsetWidth === 180")
  const narrowLayout = await run(`(() => {
    const row = document.querySelector('.explorer-navigation-row')
    return [row, row.querySelector('.explorer-search'), row.querySelector('.explorer-actions')]
      .map(element => element.getBoundingClientRect().toJSON())
  })()`)
  const [row, field, actions] = narrowLayout
  assert.ok(field.width > 80 && field.right < actions.left && actions.right <= row.right + 0.5 &&
    Math.abs(field.top + field.height / 2 - actions.top - actions.height / 2) <= 1,
    'Persistent search and file actions must share a row at narrow sidebar width: ' + JSON.stringify(narrowLayout))
  await openSearch()
  await setSearch('测试')
  await sendKey('Escape')
  await until(`document.activeElement === ${searchField} && !${searchField}.value && Boolean(${createFolder})`)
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
  const hoverFolder = '悬停验证目录'
  assert.equal((await run(`window.electronAPI.createDirectory('/fiction', ${JSON.stringify(hoverFolder)}, ${JSON.stringify(themeProject)})`)).success, true)
  const darkHover = await verifyNavigationHover(hoverFolder)
  assert.equal((await run(`window.electronAPI.delete(${JSON.stringify('/fiction/' + hoverFolder)}, ${JSON.stringify(themeProject)})`)).success, true)
  await run(`${button('根目录新建文件')}.focus(); ${button('根目录新建文件')}.click()`)
  await until("document.activeElement.getAttribute('aria-label') === '新建文件'")
  await sendKey('Escape')
  await until(`!${button('取消')}`)
  window.setContentSize(1300, 900)
  await until(`Boolean(${expandCompanion})`)
  await assertCompanionUnfocused()
  await run(`${expandCompanion}.click()`)
  await until("!document.querySelector('#workbench-companion').inert")
  await run(`${collapseCompanion}.click()`)
  await until(`document.activeElement === ${expandCompanion}`)
  assert.equal(await run("Boolean(document.querySelector('.writing-page .cm-editor'))"), false)
  const root = fs.realpathSync(project)
  const ref = mountedRef
  const input = JSON.stringify(ref)
  const address = '/fiction/第一章.md'
  const header = '---\n# author note\ncustom: preserve\n---\n'
  const original = '第一行\n第二行'
  const layoutText = ('用于验证正文换行和滚动条位置。'.repeat(12) + '\n').repeat(24)
  assert.equal((await run('window.electronAPI.createFile("/fiction", "第一章.md", ' + input + ')')).success, true)
  const vfs = await services.getProjectVfs(root)
  await vfs.transaction(address, tx => tx.edit(address, header + layoutText))
  await until("Boolean(document.querySelector('[role=treeitem][aria-label=\"第一章.md\"]'))")
  await run("document.querySelector('[role=treeitem][aria-label=\"第一章.md\"]').click()")
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(layoutText)}`)

  await run(`${button('设置')}.click()`)
  await until(`Boolean(${button('排版')})`)
  await run(`${button('排版')}.click()`)
  const spacingField = "document.querySelector('.typography-page input[aria-label=字距]')"
  await until(`Boolean(${spacingField})`)
  await run(`(() => {
    const field = ${spacingField}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '1.5')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await until("document.querySelector('.writing-preferences-preview p')?.style.letterSpacing === '1.5px'")
  await screenshot('typography-settings.png')
  await run(`${button('文稿')}.click()`)
  await until(`Boolean(${editor}) && getComputedStyle(document.querySelector('.writing-page .cm-content')).letterSpacing === '1.5px'`)
  await until(`window.electronAPI.getProjectUIState(${input}).then(state => state.writingPreferences?.letterSpacing === 1.5)`)
  await run(`${button('设置')}.click()`)
  await until(`${spacingField}?.value === '1.5'`)
  await run(`${button('恢复默认排版')}.click()`)
  await until(`${spacingField}.value === '0'`)
  await run(`${button('外观')}.click()`)
  await until("document.querySelectorAll('.aw-theme-card').length === 26")
  await run(`${button('文稿')}.click()`)
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(layoutText)}`)

  assert.equal(await run(`Boolean(${button('打开排版')})`), false)
  assert.equal(await run("document.querySelectorAll('.writing-tools button').length"), 1)
  await run(`${expandCompanion}.click()`)
  await until("!document.querySelector('#workbench-companion').inert")
  assert.deepEqual(await run("Array.from(document.querySelectorAll('.companion-tab'), item => item.textContent.trim())"), ['写作助手', '批注', '幕后企划'])
  await run("document.querySelector('#companion-tab-backstage').click()")
  await until("document.querySelector('#companion-tab-backstage').getAttribute('aria-selected') === 'true'")
  assert.equal(await run(`Boolean(${button('专注')} || ${button('退出专注')})`), false)
  assert.equal(await run("document.querySelector('.companion-backstage').offsetWidth > 0 && document.querySelector('.workbench-sidebar').offsetWidth > 0"), true)
  await run("document.querySelector('#companion-tab-chat').click()")
  await run(`${collapseCompanion}.click()`)
  await until(`Boolean(${expandCompanion})`)
  const sidebarLayout = () => run(`(() => {
    const sidebar = document.querySelector('.workbench-sidebar')
    const main = document.querySelector('.workbench-main')
    const manuscript = main.getBoundingClientRect()
    const scroller = document.querySelector('.writing-page .cm-scroller')
    const content = scroller.querySelector('.cm-content').getBoundingClientRect()
    const gutterWidth = scroller.querySelector('.cm-gutters').getBoundingClientRect().width
    const line = scroller.querySelector('.cm-line').getBoundingClientRect()
    const companion = document.querySelector('#workbench-companion').getBoundingClientRect()
    return {
      sidebar: sidebar.offsetWidth,
      sidebarMargin: parseFloat(getComputedStyle(sidebar).marginLeft),
      manuscript: manuscript.width,
      canvasWidth: content.width + gutterWidth + scroller.offsetWidth - scroller.clientWidth,
      line: { width: line.width, height: line.height, inset: line.left - manuscript.left },
      panelGap: companion.left - manuscript.right,
      scrollbarInset: manuscript.right - scroller.getBoundingClientRect().right,
      borderWidth: parseFloat(getComputedStyle(main).borderRightWidth),
      scrollable: scroller.scrollHeight > scroller.clientHeight,
      companion: { width: companion.width, left: companion.left, right: companion.right },
    }
  })()`)
  const verifySidebarWidths = async (surface, panelGap) => {
    await run(`${expandCompanion}.click()`)
    await until("!document.querySelector('#workbench-companion').inert")
    for (const [width, sidebarWidth] of [[1060, 180], [1720, 256]]) {
      window.setContentSize(width, 900)
      await until(`innerWidth === ${width} && document.querySelector('.workbench-sidebar').offsetWidth === ${sidebarWidth}`)
      const expanded = await sidebarLayout()
      assert.ok(expanded.sidebar > 0 && expanded.companion.width > 0)
      await clickCurrentTab(false)
      const collapsed = await sidebarLayout()
      const releasedWidth = expanded.sidebar + expanded.sidebarMargin
      const context = `${surface}, ${width}px`
      assert.equal(collapsed.sidebar, 0, context)
      assert.deepEqual(collapsed.companion, {
        width: expanded.companion.width + releasedWidth,
        left: expanded.companion.left - releasedWidth,
        right: expanded.companion.right,
      }, `The right sidebar must take up all released width (${context})`)
      assert.equal(collapsed.manuscript, expanded.manuscript, `Manuscript pane width (${context})`)
      assert.deepEqual(collapsed.line, expanded.line, `Line width, wrapping and alignment (${context})`)
      for (const layout of [expanded, collapsed]) {
        assert.ok(layout.scrollable, `The fixture must overflow vertically (${context})`)
        assert.equal(layout.panelGap, panelGap, `Gap between the manuscript and right sidebar (${context})`)
        assert.equal(layout.scrollbarInset, layout.borderWidth, `Scrollbar against the manuscript's inside edge (${context})`)
        const expectedCanvasWidth = Math.min(960, layout.manuscript - 48 - 2 * layout.borderWidth)
        assert.ok(Math.abs(layout.canvasWidth - expectedCanvasWidth) <= 1, `Configured manuscript canvas width (${context})`)
      }
      if (panelGap && width === 1720) await screenshot('workbench-sidebar-collapsed.png')
      await clickCurrentTab(true)
      assert.deepEqual(await sidebarLayout(), expanded, `Reopening restores the three-column layout (${context})`)
    }
    await run(`${collapseCompanion}.click()`)
    await until(`Boolean(${expandCompanion})`)
  }
  await verifySidebarWidths('background image', 8)
  await run(`${button('设置')}.click()`)
  await until(`Boolean(${button('清除')})`)
  await run(`${button('清除')}.click()`)
  await until(`${noBackground} && ${activeTheme('cobalt-hour')}`)
  await run(`${button('文稿')}.click()`)
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(layoutText)}`)
  await verifySidebarWidths('solid color', 0)
  const layoutSnapshot = await run(`window.electronAPI.readManuscript(${JSON.stringify(address)}, ${input})`)
  await run(`window.electronAPI.saveManuscript(${JSON.stringify(address)}, ${JSON.stringify(original)}, ${JSON.stringify(layoutSnapshot.digest)}, ${input})`)
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(original)}`)
  window.setContentSize(1300, 900)

  await screenshot('file-explorer-sidebar.png')
  const readNotes = 'window.electronAPI.readAnnotations(' + input + ')'
  const cards = 'document.querySelectorAll(".annotation-item")'
  const marks = 'document.querySelectorAll(".writing-page .cm-annotation")'
  const inlineInput = "document.querySelector('#companion-panel-annotations .annotation-item textarea[aria-label=批注内容]')"
  const writeComment = async text => {
    await until(`document.activeElement === ${inlineInput} && !document.querySelector('[aria-modal=true]')`)
    await run(`document.execCommand('insertText', false, ${JSON.stringify(text)})`)
    await until(`!${button('保存批注')}.disabled`)
    await run(`${button('保存批注')}.click()`)
    await until("!document.querySelector('[aria-label=批注内容]')")
  }
  const startAnnotation = async pos => {
    await run(`(${editor}).dispatch({selection:{anchor:${pos},head:${pos + 1}}})`)
    await until("document.querySelector('.writing-footer').textContent.includes('选中 1 字符')")
    assert.equal(await run(`Boolean(${button('添加批注')})`), false, 'Selecting text must leave the toolbar unchanged')
    await run("document.querySelector('.writing-page .cm-content').dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true}))")
    await until(`${button('添加批注')}?.closest('[role=menu]') && !${button('添加批注')}.disabled`)
    assert.equal(await run(`Boolean(${button('交给写作助手')} || ${button('取消引用')})`), false)
    await run(`${button('添加批注')}.click()`)
    await until(`document.activeElement === ${inlineInput} && ${inlineInput}.offsetWidth > 0`)
    assert.equal(await run(`${inlineInput}.closest('.annotation-item').querySelector('.annotation-quote').textContent`), original[pos])
    assert.equal(await run(`${button('保存批注')}.disabled && !document.querySelector('[aria-modal=true]')`), true)
  }
  await startAnnotation(1)
  await run("document.execCommand('insertText', false, '尚未定稿')")
  await run("document.querySelector('#companion-tab-chat').click()")
  await until(`!${inlineInput}`)
  await run("document.querySelector('#companion-tab-annotations').click()")
  await until(`${inlineInput}?.value === '尚未定稿'`)
  await run(`${inlineInput}.focus()`)
  await sendKey('Escape')
  await until(`!${inlineInput} && !${marks}.length && !${cards}.length`)
  assert.deepEqual((await run(readNotes)).value, [])
  await run(`${button('已处理')}.click()`)
  for (const [index, pos] of [0, 4].entries()) {
    await startAnnotation(pos)
    if (index === 1) await screenshot('annotation-inline.png')
    await writeComment(index ? '已经决定' : '犹豫')
    await until(`${cards}.length === ${index + 1} && ${marks}.length === ${index + 1}`)
  }
  await until(`${readNotes}.then(s => s.value.length === 2)`)
  const snapshot = await run(readNotes)
  assert.deepEqual(snapshot.value.map(item => [item.from, item.quote, item.comment]), [[0, '第', '犹豫'], [4, '第', '已经决定']])
  assert.equal((await run('window.electronAPI.readManuscript(' + JSON.stringify(address) + ',' + input + ')')).content, original)
  await screenshot('manuscript-annotations.png')
  await run(`${button('标为已处理')}.click()`)
  await until(`${readNotes}.then(s => s.value[0]?.resolved)`)
  await assert.rejects(run(`window.electronAPI.saveAnnotations(${input}, ${JSON.stringify(snapshot)})`))
  await window.loadURL('qings://app/index.html')
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(original)} && ${marks}.length === 1`)
  await run(`${marks}[0].click()`)
  await until(`${cards}[0]?.offsetWidth > 0 && ${cards}[0].innerText.includes('已经决定')`)
  await run(`${button('已处理')}.click()`)
  await until(`Boolean(${button('重新打开')})`)
  await run(`${button('重新打开')}.click()`)
  await run(`${button('待处理')}.click()`)
  await until(`${cards}.length === 2`)
  await run(`${cards}[1].querySelector('[aria-label=编辑批注]').click()`)
  await until("document.activeElement.getAttribute('aria-label') === '批注内容'")
  await run("document.activeElement.select()")
  await writeComment('下定决心')
  await until(`${readNotes}.then(s => s.value[1]?.comment === '下定决心' && s.value[0]?.comment === '犹豫')`)
  assert.equal((await run(`window.electronAPI.createFile('/fiction', '批注跳转.md', ${input})`)).success, true)
  await until(`Boolean(${fileRow('批注跳转.md')})`)
  await run(`${fileRow('批注跳转.md')}.click()`)
  await until(`(${editor})?.state.sliceDoc() === ''`)
  assert.equal((await run(`window.electronAPI.rename(${JSON.stringify(address)}, '改名.md', ${input})`)).success, true)
  await until(`${readNotes}.then(s => s.value.every(n => n.path === '/fiction/改名.md'))`)
  assert.equal((await run(`window.electronAPI.rename('/fiction/改名.md', '第一章.md', ${input})`)).success, true)
  await until(`${readNotes}.then(s => s.value.every(n => n.path === ${JSON.stringify(address)}))`)
  await run(`${cards}[1].querySelector('.annotation-quote').click()`)
  await until(`(${editor})?.state.selection.main.anchor === 4`)
  assert.equal((await run(`window.electronAPI.delete('/fiction/批注跳转.md', ${input})`)).success, true)
  await run("document.querySelector('[aria-label=全选批注]').click()")
  await until(`Boolean(${button('交给助手 (2)')} && ${button('删除所选')})`)
  await run(`${button('交给助手 (2)')}.click()`)
  await until("document.querySelectorAll('.chat-annotation').length === 2")
  await run(`${button('设置')}.click()`)
  await until(`!(${editor})`)
  const writeWhileHidden = async body => {
    const saved = await run(`window.electronAPI.readManuscript(${JSON.stringify(address)}, ${input})`)
    await run(`window.electronAPI.saveManuscript(${JSON.stringify(address)}, ${JSON.stringify(body)}, ${JSON.stringify(saved.digest)}, ${input})`)
  }
  await writeWhileHidden('序\n' + original)
  await until(`${readNotes}.then(s => s.value[1]?.line === 3 && s.value[1].from === 6)`)
  await writeWhileHidden(original)
  await until(`${readNotes}.then(s => s.value[1]?.line === 2 && s.value[1].from === 4)`)
  await run(`${button('文稿')}.click()`)
  await until(`${marks}.length === 2`)
  await run(`(${editor}).dispatch({changes:[{from:0,insert:'前'},{from:4,to:5,insert:'其'}]})`)
  await until(`${readNotes}.then(s => s.value[0].from === 1 && s.value[1].quote === '其' && s.value[1].original === '第')`)
  await run(`(${editor}).dispatch({changes:{from:1,to:2,insert:''}})`)
  await until(`${readNotes}.then(s => s.value[0].detached && s.value[0].comment === '犹豫')`)
  await run("document.querySelector('#companion-tab-annotations').click()")
  await startAnnotation(1)
  await writeComment('保留这条')
  await until(`${readNotes}.then(s => s.value.length === 3)`)
  assert.equal(await run(`Boolean(${button('删除所选')})`), false)
  await run("document.querySelector('[aria-label=\"勾选批注 犹豫\"]').click()")
  await until(`Boolean(${button('删除所选')})`)
  await run("document.querySelector('[aria-label=\"勾选批注 下定决心\"]').click()")
  await until(`Boolean(${button('交给助手 (2)')})`)
  await run(`${button('删除所选')}.click()`)
  await until("document.querySelector('[role=alertdialog]')?.innerText.includes('2 条批注')")
  await sendKey('Escape')
  await until(`!${button('确认删除')} && ${cards}.length === 3 && Boolean(${button('交给助手 (2)')})`)
  await run(`${button('删除所选')}.click()`)
  await until(`Boolean(${button('确认删除')})`)
  await run(`${button('确认删除')}.click()`)
  await until(`${cards}.length === 1 && ${marks}.length === 1 && !${button('删除所选')}`)
  await until(`${readNotes}.then(s => s.value.length === 1 && s.value[0].comment === '保留这条')`)
  await run(`${button('删除批注')}.click()`)
  await until(`Boolean(${button('确认删除')})`)
  await run(`${button('确认删除')}.click()`)
  await until(`!${cards}.length`)
  await run(`(${editor}).dispatch({changes:{from:0,to:(${editor}).state.doc.length,insert:${JSON.stringify(original)}}})`)
  await run(`${collapseCompanion}.click()`)
  await until(`${readNotes}.then(s => !s.value.length)`)
  await until(`window.electronAPI.readManuscript(${JSON.stringify(address)}, ${input}).then(s => s.content === ${JSON.stringify(original)})`)
  await assertRendererSecurity(window)
  const sibling = JSON.stringify('/fiction/第二章.md')
  assert.equal((await run('window.electronAPI.createFile("/fiction", "第二章.md", ' + input + ')')).success, true)
  const siblingBefore = await run('window.electronAPI.readManuscript(' + sibling + ',' + input + ')')
  await run('window.electronAPI.saveManuscript(' + sibling + ', "第三行", ' + JSON.stringify(siblingBefore.digest) + ',' + input + ')')
  await until("document.body.innerText.includes('全书 9 字符')")
  await run(`${button('设置')}.click()`)
  await until(`Boolean(${paperCard})`)
  await run(`${paperCard}.click()`)
  await until(activeTheme('warm-parchment'))
  await run(`${button('文稿')}.click()`)
  const lightHover = await verifyNavigationHover('第二章.md')
  assert.notEqual(lightHover.backgroundColor, darkHover.backgroundColor, 'The navigation hover background must follow the theme')
  assert.notEqual(lightHover.icon, darkHover.icon, 'The navigation hover foreground must follow the theme')
  await verifyNavigationHover('第一章.md', true)
  assert.equal(await run("document.querySelector('.writing-tools').textContent.includes('另存为…')"), false)
  const file = path.join(root, 'vfs/fiction/第一章.md')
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
  const appendix = '/fiction/附录.md'
  const appendixBody = '附录首行\n' + ('这是一段很长的前缀'.repeat(14) + '附录命中\n').repeat(24)
  await vfs.transaction(appendix, tx => tx.edit(appendix, appendixBody))
  await openSearch()
  await setSearch('第二行保留')
  await until(`${searchHit(address)}?.querySelector('mark')?.textContent === '第二行保留' && !${searchHit(address)}.disabled`)
  await run(`${searchHit(address)}.click()`)
  await until(`(${editor})?.state.doc.lineAt((${editor}).state.selection.main.head).number === 2`)
  await setSearch('')
  await until(`Boolean(${fileRow('附录.md')})`)
  await run(`${fileRow('附录.md')}.click()`)
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(appendixBody)}`)
  assert.equal(await run(`(${editor}).state.doc.lineAt((${editor}).state.selection.main.head).number`), 1, 'A regular open must not replay another document’s search jump')
  await openSearch()
  await setSearch('附录命中')
  const appendixHit = searchHit(appendix)
  await until(`${appendixHit}?.querySelector('mark')?.textContent === '附录命中'`)
  assert.equal(await run(`${appendixHit}.querySelector('.explorer-search-hit-preview').textContent.startsWith('…')`), true)
  const explorerScroll = `${activeExplorer}.querySelector('.file-tree-scroll')`
  assert.equal(await run(`(${explorerScroll}.scrollTop = 420, ${explorerScroll}.scrollTop)`), 420)
  const searchesBeforeSwitch = sidebarSearches
  const toggleSidebar = async () => {
    await clickCurrentTab(false)
    await clickCurrentTab(true)
  }
  await toggleSidebar()
  await until(`${explorerScroll}.scrollTop === 420`)
  const appendixGroup = fileRow('附录.md')
  await run(`${appendixGroup}.querySelector('button').click()`)
  await toggleSidebar()
  await until(`${appendixGroup}?.getAttribute('aria-expanded') === 'false' && !${appendixHit}`)
  assert.equal(sidebarSearches, searchesBeforeSwitch, 'Toggling the sidebar must reuse settled search results')
  rejectSidebarSearch = true
  await setSearch('失败后重试')
  await until(`${activeExplorer}.querySelector('.explorer-search-error [role="alert"]')?.textContent.includes('模拟检索失败')`)
  assert.equal(await run(noSearchMatches), false)
  rejectSidebarSearch = false
  await run(button('重试') + '.click()')
  await until(noSearchMatches)
  await setSearch('第二行保留')
  await until(`Boolean(${searchHit(address)} && !${searchHit(address)}.disabled)`)
  await run(`${searchHit(address)}.click()`)
  await until(`(${editor})?.state.sliceDoc() === ${JSON.stringify(mature)}`)
  window.setContentSize(900, 900)
  await until("innerWidth === 900 && document.querySelector('.workbench-sidebar').hidden")
  await clickCurrentTab(true)
  await until(`Boolean(${searchHit(address)} && !${searchHit(address)}.disabled)`)
  await run(`${searchHit(address)}.click()`)
  await until("document.querySelector('.workbench-sidebar').hidden")
  window.setContentSize(1300, 900)
  await until("innerWidth === 1300")
  await clickCurrentTab(true)
  await until(`${searchField}?.value === '第二行保留'`)
  await setSearch('第一章')
  await until(`${fileRow('第一章.md')}?.querySelector('mark')?.textContent === '第一章' && !${fileRow('附录.md')}`)
  assert.equal(await run(`${fileRow('第一章.md')}.draggable`), false)
  await run(`${explorerSearch}.querySelector('[aria-label="清空搜索"]').click()`)
  await until(`${searchField}.value === '' && !${activeExplorer}.querySelector('.explorer-search-hit')`)
  await until(`Boolean(${fileRow('附录.md')}) && ${fileRow('第二章.md')}.draggable`)
  await run('window.__fileTreeDrag = new DataTransfer()')
  const dragAt = (element, type, ratio = 0.03) => run(`(() => {
    const row = ${element}
    const bounds = row.getBoundingClientRect()
    row.dispatchEvent(new DragEvent('${type}', {
      bubbles: true, cancelable: true, dataTransfer: window.__fileTreeDrag, clientY: bounds.top + bounds.height * ${ratio},
    }))
  })()`)
  const drag = (name, type, ratio) => dragAt(fileRow(name), type, ratio)
  await drag('第二章.md', 'dragstart')
  await drag('第一章.md', 'dragover')
  await until(`${fileRow('第一章.md')}.parentElement.dataset.insert === 'before'`)
  const beforeReorder = fictionTreeReads
  await drag('第一章.md', 'drop')
  await until("document.querySelector('[role=treeitem]')?.getAttribute('aria-label') === '第二章.md'")
  const ordered = await vfs.query('/fiction', tx => tx.snapshot('/fiction'))
  await until(`${fileRow('第二章.md')}.draggable`)
  assert.equal(fictionTreeReads - beforeReorder, 1, 'One reorder should refresh the fiction tree once')
  assert.deepEqual(ordered.children.map(child => child.name), ['第二章.md', '第一章.md', '附录.md'])
  const branch = '/fiction/拖放验证卷'
  const collapsed = '/fiction/收纳验证卷'
  await services.changeResources(root, ['/fiction'], async tx => {
    await tx.declare(branch, 'directory')
    await tx.declare(collapsed, 'directory')
    for (let index = 0; index < 26; index++) await tx.declare(`${branch}/验证子章${index}.md`, 'file')
  })
  services.publishProjectResourceChanged(window.webContents, ref, { scope: 'workspace', resourceId: '/fiction', path: '/fiction', kind: 'structure' })
  await until(`Boolean(${fileRow('拖放验证卷')})`)
  await run(`${fileRow('拖放验证卷')}.querySelector('.file-tree-row-icon--folder').click()`)
  await until(`Boolean(${fileRow('验证子章25.md')})`)
  assert.equal(await run(`(${explorerScroll}.scrollTop = 240, ${explorerScroll}.scrollTop)`), 240)
  await openSearch()
  await setSearch('验证子章25')
  await until(`${fileRow('验证子章25.md')} && !${fileRow('验证子章24.md')} && !${fileRow('附录.md')}`)
  await sendKey('ArrowDown')
  await until(`document.activeElement === ${fileRow('拖放验证卷')}`)
  await sendKey('ArrowLeft')
  await until(`!${fileRow('验证子章25.md')}`)
  await setSearch('')
  await until(`${explorerScroll}.scrollTop === 240 && Boolean(${fileRow('验证子章24.md')})`)
  await run(`${explorerScroll}.scrollTop = 0; window.__fileTreeDrag = new DataTransfer()`)
  await drag('附录.md', 'dragstart')
  await drag('拖放验证卷', 'dragover', 0.98)
  await until(`${fileRow('拖放验证卷')}.parentElement.dataset.insert === 'after'`)
  assert.equal(await run(`getComputedStyle(${fileRow('拖放验证卷')}.parentElement, '::after').bottom`), '0px')
  await drag('拖放验证卷', 'drop', 0.98)
  await until(`${fileRow('拖放验证卷')}.parentElement.nextElementSibling?.firstElementChild?.dataset.treePath === '${appendix}'`)
  await until(`${fileRow('附录.md')}.draggable`)
  await run('window.__fileTreeDrag = new DataTransfer()')
  await drag('附录.md', 'dragstart')
  await drag('收纳验证卷', 'dragover', 0.5)
  await until(`${fileRow('收纳验证卷')}.classList.contains('is-drop-target')`)
  await drag('收纳验证卷', 'drop', 0.5)
  await until(`${fileRow('附录.md')}?.dataset.treePath === '${collapsed}/附录.md' && ${fileRow('附录.md')}.dataset.revealed === 'true'`)
  assert.equal(await run(`${fileRow('收纳验证卷')}.getAttribute('aria-expanded')`), 'true')
  const startAppendixDrag = async () => {
    await until(`${fileRow('附录.md')}?.draggable`)
    await run('window.__fileTreeDrag = new DataTransfer()')
    await drag('附录.md', 'dragstart')
  }
  const insertAppendix = async (name, position, targetPath) => {
    await startAppendixDrag()
    await until(`${fileRow('附录.md')}.classList.contains('is-dragging')`)
    const ratio = position === 'before' ? -0.05 : 0.9
    assert.equal(await run(`(() => {
      const row = ${fileRow(name)}
      row.scrollIntoView({ block: 'center' })
      const rect = row.getBoundingClientRect()
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height * ${ratio})?.closest('.file-tree-row') === row
    })()`), true, 'The inter-row gap and row edges must be reachable during a drag')
    await drag(name, 'dragover', ratio)
    await until(`${fileRow(name)}.parentElement.dataset.insert === '${position}'`)
    const reads = fictionTreeReads
    await drag(name, 'drop', ratio)
    await until(`${fileRow('附录.md')}?.dataset.treePath === '${targetPath}' && ${fileRow('附录.md')}.draggable`)
    assert.equal(fictionTreeReads - reads, 1)
  }
  await insertAppendix('验证子章1.md', 'before', branch + '/附录.md')
  const branchNames = async () => (await vfs.listDirectory(branch)).map(child => child.name)
  assert.deepEqual((await branchNames()).slice(0, 3), ['验证子章0.md', '附录.md', '验证子章1.md'])
  await insertAppendix('拖放验证卷', 'before', appendix)
  assert.equal(await run(`${fileRow('附录.md')}.parentElement.nextElementSibling.firstElementChild.dataset.treePath`), branch)
  await insertAppendix('验证子章1.md', 'after', branch + '/附录.md')
  assert.deepEqual((await branchNames()).slice(1, 4), ['验证子章1.md', '附录.md', '验证子章2.md'])
  await startAppendixDrag()
  const rootEnd = `${explorerScroll}.querySelector('.file-tree-root-end')`
  await until(`Boolean(${rootEnd})`)
  const checkRootDropArea = async () => {
    assert.equal(await run(`(() => {
      const scroll = ${explorerScroll}
      scroll.scrollTop = scroll.scrollHeight
      const rect = scroll.getBoundingClientRect()
      return document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 28) === ${rootEnd}
    })()`), true, 'The bottom of the tree must accept a drop at the partition root')
  }
  await checkRootDropArea()
  await dragAt(rootEnd, 'dragover', 0.5)
  await until(`${fileRow('收纳验证卷')}.parentElement.dataset.insert === 'after'`)
  await dragAt(rootEnd, 'drop', 0.5)
  await until(`${fileRow('附录.md')}?.dataset.treePath === '${appendix}'`)
  assert.equal((await vfs.listDirectory('/fiction')).at(-1).name, '附录.md')
  assert.equal((await vfs.read(appendix)).text, appendixBody)
  await startAppendixDrag()
  await drag('收纳验证卷', 'drop', 0.5)
  await until(`${fileRow('附录.md')}?.dataset.treePath === '${collapsed}/附录.md' && ${fileRow('附录.md')}.draggable`)
  await run(`${fileRow('拖放验证卷')}.querySelector('.file-tree-row-icon--folder').click()`)
  await until(`!${fileRow('验证子章1.md')}`)
  await startAppendixDrag()
  await until(`Boolean(${rootEnd})`)
  await checkRootDropArea()
  await drag('附录.md', 'dragend')
  await until(`!${rootEnd}`)
  await openFileMenu('附录.md')
  await until(`Boolean(${button('移动到…')})`)
  await run(button('移动到…') + '.click()')
  await until("Boolean(document.querySelector('[role=dialog] select[aria-label=目标目录]'))")
  await run(`(() => {
    const select = document.querySelector('[role=dialog] select')
    select.value = '/fiction'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await run(button('移动') + '.click()')
  await until(`${fileRow('附录.md')}?.dataset.treePath === '${appendix}' && !document.querySelector('[role=dialog]')`)
  assert.equal((await vfs.read(appendix)).text, appendixBody)
  for (const folder of [branch, collapsed]) assert.equal((await run(`window.electronAPI.delete(${JSON.stringify(folder)}, ${input})`)).success, true)
  assert.deepEqual(await run('window.electronAPI.searchManuscripts(".", ' + input + ')'), { results: [], complete: true })
  await verifyContextMenu(window, '[data-tree-path="/fiction/第一章.md"]', '.file-tree-scroll')
  await run('window.electronAPI.createDirectory("/backstage", "主线", ' + input + ')')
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
  assert.deepEqual(fs.readdirSync(exported).sort(), ['copy.md', 'sibling.md'])
  assert.equal(await run('(' + editor + ').state.sliceDoc()'), mature)
  const memoryEditor = editor
  const skillEditor = "document.querySelector('.aw-skill-workspace .cm-content')?.cmTile?.root?.view"
  const memoryAddress = '/memory/背景资料.md'
  const skillAddress = '/skill/custom-skill-creator/SKILL.md'
  const viewStates = '(await window.electronAPI.getProjectUIState(' + input + ')).editorViewStates'
  const persistedColumn = address => '(async () => ' + viewStates + '?.[' + JSON.stringify(address) + ']?.state.headColumn)()'
  const setCaret = (editorView, column, line = 1) => run('(() => { const view = ' + editorView + '; view.dispatch({ selection: { anchor: view.state.doc.line(' + line + ').from + ' + column + ' } }) })()')
  await run('window.electronAPI.editMemory(' + input + ', ' + JSON.stringify([{ path: memoryAddress, digest: null, content: '记忆正文\n\n[定义](/skill/custom-skill-creator/SKILL.md#L4)' }]) + ')')
  await setCaret(editor, 1)
  await clickCurrentTab(false)
  await run(button('幕后企划') + '.click()')
  await until(`${button('幕后企划')}.ariaExpanded === "true"`)
  await clickCurrentTab(false)
  await clickCurrentTab(true)
  assert.deepEqual(await run(projectActions), [], 'Backstage has no project actions')
  for (const [method, parent, name] of [['createDirectory', '/backstage/主线', '第一卷'], ['createFile', '/backstage/主线/第一卷', '雨夜来信.md'], ['createFile', '/backstage/主线', '人物动机.md'], ['createFile', '/backstage', '伏笔清单.md']]) {
    assert.equal((await run('window.electronAPI.' + method + '(' + JSON.stringify(parent) + ',' + JSON.stringify(name) + ',' + input + ')')).success, true)
  }
  const folderText = '# 第一卷 · 雨夜来信\n\n旧书店收到一封没有邮戳的信。林远认出了信封上的字，却想不起上一次见到写信的人是什么时候。\n\n## 本卷安排\n\n先让读者看到信封上的折痕，在第二次来信时揭开它的来历。'
  const folderRow = 'document.querySelector(\'[data-tree-path="/backstage/主线"]\')'
  await until('Boolean(' + folderRow + ')')
  await run(`${folderRow}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`)
  await until('Boolean(document.querySelector(\'[role="menu"][aria-label="文件操作"]\'))')
  assert.equal(await run(`Boolean(${button('连续阅读')})`), false, 'Backstage folder uses the standard file menu')
  await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
  await until('!document.querySelector(\'[role="menu"][aria-label="文件操作"]\')')
  await run(folderRow + '.click()')
  await until('Boolean((' + editor + '))')
  await run('(' + editor + ').dispatch({changes:{from:0,insert:' + JSON.stringify(folderText) + '}})')
  await until('window.electronAPI.readManuscript("/backstage/主线", ' + input + ').then(value => value.content === ' + JSON.stringify(folderText) + ')')
  await run(folderRow + '.querySelector("button").click()')
  assert.equal(await run('(' + editor + ').state.sliceDoc()'), folderText)
  await run('document.querySelector(\'[aria-label="展开第一卷"]\').click()')
  await until('Boolean(document.querySelector(\'[data-tree-path="/backstage/主线/第一卷/雨夜来信.md"]\'))')
  await screenshot('backstage-workspace.png')
  await run(folderRow + '.querySelector("button").click()')
  await until(`!${fileRow('雨夜来信.md')}`)
  await openSearch()
  await setSearch('雨夜来信')
  await until(`Boolean(${fileRow('雨夜来信.md')}) && !${fileRow('人物动机.md')} && !${fileRow('伏笔清单.md')}`)
  await sendKey('Escape')
  await until(`!${fileRow('雨夜来信.md')} && !${searchField}.value`)
  await setSearch('邮戳')
  await until(`${searchHit('/backstage/主线')}?.textContent.includes('邮戳')`)
  await screenshot('file-tree-search.png')
  await run(`${searchHit('/backstage/主线')}.click()`)
  await until('(' + editor + ')?.state.doc.lineAt((' + editor + ').state.selection.main.head).number === 3')
  await run(button('文稿') + '.click()')
  await run(expandCompanion + '?.click()')
  await run("document.querySelector('#companion-tab-backstage').click()")
  const planItem = "Array.from(document.querySelectorAll('.backstage-panel-item')).find(node => node.textContent.trim() === '主线')"
  await until('Boolean(' + planItem + ')')
  const fictionBefore = await run('(' + editor + ')?.state.sliceDoc()')
  await run(planItem + '.click()')
  const sideEditor = editor.replace('.writing-page', '.companion-backstage')
  await until('(' + sideEditor + ')?.state.sliceDoc() === ' + JSON.stringify(folderText))
  await run('(' + sideEditor + ').dispatch({changes:{from:0,insert:"新增伏笔。"}})')
  assert.equal(await run('(' + editor + ')?.state.sliceDoc()'), fictionBefore)
  await run(button('幕后企划') + '.click()')
  const revisedPlan = JSON.stringify('新增伏笔。' + folderText)
  await until('(' + editor + ')?.state.sliceDoc() === ' + revisedPlan)
  await until('window.electronAPI.readManuscript("/backstage/主线", ' + input + ').then(value => value.content === ' + revisedPlan + ')')
  await run(button('作品长期记忆') + '.click()')
  assert.deepEqual(await run(projectActions), [], 'Memory has no project actions')
  await until('Boolean(document.querySelector(\'[data-tree-path="/memory/背景资料.md"]\'))')
  await openSearch()
  await setSearch('邮戳')
  await until(noSearchMatches)
  await setSearch('记忆正文')
  await until(`${searchHit(memoryAddress)}?.textContent.includes('记忆正文')`)
  await run(`${searchHit(memoryAddress)}.click()`)
  await until('(' + memoryEditor + ')?.state.sliceDoc() === "记忆正文\\n\\n[定义](/skill/custom-skill-creator/SKILL.md#L4)"')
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
  const skillDescriptionLayout = `(() => {
    const header = document.querySelector('.skill-detail-heading')
    const description = header.querySelector('.skill-description-content')
    const text = description.getBoundingClientRect()
    const menu = header.querySelector('[aria-haspopup="menu"]').getBoundingClientRect()
    const gap = parseFloat(getComputedStyle(header).columnGap)
    return Math.abs(text.left - header.getBoundingClientRect().left) < 1 && Math.abs(text.right + gap - menu.left) < 1 &&
      description.scrollWidth <= description.clientWidth
  })()`
  assert.equal(await run(skillDescriptionLayout), true, 'Skill description must use the space up to the header menu on a wide window')
  await screenshot('vfs-skill-reading.png')
  const [wideWidth, windowHeight] = window.getContentSize()
  window.setContentSize(760, windowHeight)
  await until('window.innerWidth < 800')
  assert.equal(await run(skillReadingLayout), true, 'Skill text and tables must stay within the content pane on a narrow window')
  assert.equal(await run(skillDescriptionLayout), true, 'Skill description must wrap within the space before the header menu on a narrow window')
  window.setContentSize(wideWidth, windowHeight)
  await until('window.innerWidth > 1000')
  await run(button('编辑') + '.click()')
  await until("Boolean((" + skillEditor + ")?.state.doc.length)")
  const readSkill = () => run(`window.electronAPI.readSkillDocument(${JSON.stringify(skillAddress)}, ${input})`)
  const originalSkill = await readSkill()
  const originalSkillLineBreak = originalSkill.content.match(/\r\n|\n|\r/)?.[0] ?? '\n'
  const skillDescription = '用于验证 Skill 说明与正文一同保存'
  const skillTail = '\n\n[查看记忆](/memory/背景资料.md#L2-L3)\n\n[阅读资料](references/ui-verification.md)\n\n| 名称 | 状态 |\n| --- | --- |\n| 示例 | 可用 |\n\n```text\n验证代码块\n```'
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
  await run(button('Skill 文件') + '.click()')
  await run(`[...document.querySelectorAll('[role="option"]')].find(node => node.textContent.trim() === 'SKILL.md').click()`)
  const skillLink = label => `[...document.querySelectorAll('.skill-reading a')].find(node => node.textContent === '${label}')`
  await until(`Boolean(${skillLink('查看记忆')})`)
  await run(skillLink('查看记忆') + '.click()')
  const memoryLink = "document.querySelector('.writing-page a.cm-link-widget')"
  const atLine = (view, line) => `(() => {
    const state = (${view})?.state
    return state?.selection.main.empty && state.selection.main.head === state.doc.line(${line}).from
  })()`
  await until(memoryLink + "?.textContent === '定义'")
  await until(atLine(memoryEditor, 2))
  await setCaret(memoryEditor, 3)
  await run(`(() => {
    const link = ${memoryLink}
    link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    link.click()
  })()`)
  await until(atLine(skillEditor, 4))
  await run(button('完成编辑') + '.click()')
  await until(`Boolean(${skillLink('阅读资料')})`)
  await run(skillLink('阅读资料') + '.click()')
  await until(`${button('Skill 文件')}?.textContent.includes(${JSON.stringify(referencePath)}) && document.querySelector('.skill-reading')?.textContent === '文件为空'`)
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
  const activeFile = path.join(root, 'vfs/fiction/第一章.md')
  const savedRaw = fs.readFileSync(activeFile, 'utf8')
  const externalBody = '外部编辑器保存的版本'
  fs.writeFileSync(activeFile, savedRaw.slice(0, -mature.length) + externalBody)
  await run("window.dispatchEvent(new Event('focus'))")
  await until('(' + editor + ')?.state.sliceDoc() === ' + JSON.stringify(externalBody))

  const descriptor = path.join(root, 'vfs/fiction/.directory.md')
  const savedDescriptor = fs.readFileSync(descriptor, 'utf8')
  const remaining = (await vfs.listDirectory('/fiction')).filter(child => child.name !== '第一章.md')
  const authorDraft = externalBody + '\n作者尚未保存的输入'
  await run('(() => { const view = ' + editor + '; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ' + JSON.stringify(authorDraft) + ' } }) })()')
  fs.writeFileSync(descriptor, '---\nchildren: ' + JSON.stringify(remaining) + '\n---\n')
  await run("window.dispatchEvent(new Event('focus'))")
  await until("Boolean(document.querySelector('.writing-conflict')) && (" + editor + ')?.state.sliceDoc() === ' + JSON.stringify(authorDraft))
  await until('window.electronAPI.readManuscriptDraft(' + JSON.stringify(address) + ', ' + input + ').then(draft => draft?.content === ' + JSON.stringify(authorDraft) + ')')
  assert.equal(fs.readFileSync(activeFile, 'utf8'), savedRaw.slice(0, -mature.length) + externalBody)
  fs.writeFileSync(descriptor, savedDescriptor)
  fs.writeFileSync(activeFile, savedRaw)
  await run(button('使用磁盘内容（放弃我的修改）') + '.click()')
  await until("!document.querySelector('.writing-conflict') && (" + editor + ')?.state.sliceDoc() === ' + JSON.stringify(mature))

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
  await until(`!${fileRow('第一章.md')} && !(${editor}) && document.body.innerText.includes('选择或新建正文')`)
  assert.equal(await run("Boolean(document.querySelector('.writing-conflict'))"), false)
  await run(`${fileRow('第二章.md')}.click()`)
  await until(`(${editor})?.state.sliceDoc() === '第三行'`)
  await until(`window.electronAPI.readManuscriptDraft(${activePath}, ${input}).then(draft => draft === null)`)

  await until("document.querySelector('.writing-footer').innerText.includes('全书')")
  failNextCount = true
  await run("window.electronAPI.createDirectory('/fiction', '统计失败时可见', " + input + ')')
  await until("Boolean(" + fileRow('统计失败时可见') + ") && !document.querySelector('.writing-footer').innerText.includes('全书')")
  assert.equal(failNextCount, false)
  await run("window.dispatchEvent(new Event('focus'))")
  await until("document.querySelector('.writing-footer').innerText.includes('全书')")

  window.webContents.send('app:closeRequested')
  const closeDeadline = Date.now() + 10000
  while (closeSender === undefined && Date.now() < closeDeadline) await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(closeSender, window.webContents.id, 'Pending editor view states prevented the window from closing')
  console.log('Verified built Electron renderer and preload: sidebar layout and scrollbar alignment, theme, navigation hover, VFS editing, Skill reading and bundled refresh, Agent deletion of the active manuscript, search and sorting, view and caret restore, and window close.')
}
main().then(() => {
  window?.destroy()
  app.quit()
}, error => {
  console.error(error)
  window?.destroy()
  app.exit(1)
})
