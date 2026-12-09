const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { pathToFileURL } = require('node:url')
const { app, dialog } = require('electron')

// Run the same startup/IPC check against release files and their own dependencies.
// Only the verification host is adapted; production startup has no test switches.
const resourcesArgument = process.argv.slice(2).find(argument => !argument.startsWith('--'))
const packagedResources = resourcesArgument ? path.resolve(resourcesArgument) : null
if (packagedResources) {
  Object.defineProperty(app, 'isPackaged', { value: true })
  Object.defineProperty(process, 'resourcesPath', { value: packagedResources })
}

// Exercise the real bundled entry with optional ws accelerators absent.
const originalLoad = Module._load
Module._load = function (id, ...args) {
  if (id === 'bufferutil' || id === 'utf-8-validate') {
    const error = new Error(`Optional dependency unavailable: ${id}`)
    error.code = 'MODULE_NOT_FOUND'
    throw error
  }
  return originalLoad.call(this, id, ...args)
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'qings-startup-'))
const project = path.join(profile, '小说 test')
const fiction = path.join(project, 'vfs/fiction')
fs.mkdirSync(fiction, { recursive: true })
fs.writeFileSync(path.join(fiction, '.directory.md'), '---\nchildren:\n  - name: "章节.md"\n    kind: "file"\n---\n')
fs.writeFileSync(path.join(fiction, '章节.md'), '线索😀\n正文')
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.commandLine.appendSwitch('disable-gpu')
delete process.env.ELECTRON_RENDERER_URL
let completed = false
function finish(error) {
  if (completed) return
  completed = true
  if (error) console.error(error)
  else console.log(`Verified ${packagedResources ? 'packaged' : 'built'} application startup without optional ws native dependencies, opening a project from the manuscript sidebar, project statistics and search through trusted IPC${packagedResources ? ', renderer editing/saving' : ''}.`)
  app.exit(error ? 1 : 0)
}
dialog.showErrorBox = (title, message) => finish(new Error(`${title}: ${message}`))
process.on('uncaughtException', finish)
process.on('unhandledRejection', finish)
setTimeout(() => finish(new Error('Application startup timed out')), 30000)
app.on('browser-window-created', (_event, window) => {
  window.on('ready-to-show', () => window.hide())
  window.webContents.once('did-fail-load', (_event, code, description) => finish(new Error(`${code}: ${description}`)))
  window.webContents.once('did-finish-load', async () => {
    try {
      await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const deadline = Date.now() + 10000;
        const poll = () => {
          if (document.getElementById('root')?.childElementCount) return resolve(true);
          if (Date.now() > deadline) return reject(new Error('Renderer did not mount'));
          setTimeout(poll, 50);
        };
        poll();
      })`)
      const result = await window.webContents.executeJavaScript(`(async () => {
        const projectRef = await window.electronAPI.setCurrentProjectPath(${JSON.stringify(project)});
        const [statistics, matches] = await Promise.all([
          window.electronAPI.getProjectWritingStatistics(projectRef),
          window.electronAPI.searchManuscripts('线索', projectRef),
        ]);
        await window.electronAPI.setCurrentProjectPath('');
        await window.electronAPI.releaseProject(projectRef);
        return { statistics, matches };
      })()`)
      assert.equal(result.statistics.total, 5)
      assert.deepEqual(result.statistics.files, { '/fiction/章节.md': 5 })
      assert(result.matches.results.length >= 1, 'Search must preserve the literal match')
      assert(result.matches.results.every(hit => hit.path === '/fiction/章节.md'))
      assert(result.matches.results.some(hit => hit.line === 1 && hit.text.includes('线索')), 'Search must preserve source line coordinates')
      assert.equal(typeof result.matches.complete, 'boolean')
      const packageFile = packagedResources
        ? path.join(packagedResources, 'app.asar/package.json')
        : path.resolve(__dirname, '../package.json')
      const packageInfo = JSON.parse(fs.readFileSync(packageFile, 'utf8'))
      if (packageInfo.repository.url === 'https://github.com/OWNER/REPOSITORY') {
        const update = await window.webContents.executeJavaScript('window.electronAPI.checkAppUpdate()')
        assert.equal(update.checked, true, 'Placeholder repository check must complete through trusted IPC')
        assert.equal(update.availableVersion, null)
        assert.equal(update.readyVersion, null)
        assert.equal(update.noticeVersion, null)
      }
      const openButtons = await window.webContents.executeJavaScript(`(async () => {
        const findOpenButton = () => [...document.querySelectorAll('.workbench-sidebar > div:not([hidden]) .file-explorer button')]
          .find(node => node.textContent.trim() === '打开项目' || node.getAttribute('aria-label') === '切换项目');
        const counts = [];
        for (const label of ['幕后企划', '作品长期记忆', '文稿']) {
          document.querySelector('.app-rail button[aria-label="' + label + '"]').click();
          await new Promise(resolve => requestAnimationFrame(resolve));
          counts.push(Boolean(findOpenButton()));
        }
        findOpenButton()?.click();
        return counts;
      })()`)
      assert.deepEqual(openButtons, [false, false, true], 'Only the manuscript sidebar can open a project from an empty workspace')
      await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const started = Date.now();
        const poll = () => {
          const row = document.querySelector('[data-tree-path="/fiction/章节.md"]');
          if (row) { row.click(); return resolve(); }
          if (Date.now() - started > 10000) return reject(new Error('Project tree did not load'));
          setTimeout(poll, 50);
        }; poll();
      })`)
      if (packagedResources) {
        await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
          const started = Date.now();
          const poll = () => {
            const lines = [...document.querySelectorAll('.cm-content .cm-line')].map(line => line.textContent).join('\\n');
            if (lines === '线索😀\\n正文') return resolve();
            if (Date.now() - started > 10000) return reject(new Error('Packaged editor did not load the manuscript'));
            setTimeout(poll, 50);
          }; poll();
        })`)
        await window.webContents.executeJavaScript(`document.querySelector('.cm-content').focus()`)
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'End', modifiers: ['control'] })
        window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'End', modifiers: ['control'] })
        await window.webContents.insertText('清理验收')
        const deadline = Date.now() + 10000
        while (fs.readFileSync(path.join(fiction, '章节.md'), 'utf8') !== '线索😀\n正文清理验收') {
          assert(Date.now() < deadline, 'Packaged editor failed to save the manuscript')
          await new Promise(resolve => setTimeout(resolve, 50))
        }
      }
      finish()
    } catch (error) { finish(error) }
  })
})
app.on('quit', () => {
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* Windows may retain cache handles. */ }
})
const entry = packagedResources
  ? path.join(packagedResources, 'app.asar/out/main/index.mjs')
  : path.resolve(__dirname, '../out/main/index.mjs')
import(pathToFileURL(entry).href).catch(finish)
