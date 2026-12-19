import { useState } from 'react'
import { useManuscript } from '../../src/renderer/src/features/editor/useManuscript'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { WorkbenchCompanion } from '../../src/renderer/src/components/WorkbenchCompanion'
import { BackstagePanel } from '../../src/renderer/src/features/editor/BackstagePanel'
import { CodeMirrorAdapter } from '../../src/renderer/src/components/markdown-editor/CodeMirrorAdapter'
import { DEFAULT_WRITING_PREFERENCES } from '../../src/shared/manuscript'
import { characterCount } from '../../src/shared/character-count'
import { writingSourceLineCount } from '../../src/renderer/src/components/writing-layout'
import { applyAppTheme } from '../../src/renderer/src/themes/appThemes'

const root = 'project_performance'
const folder = '/backstage/长篇'
const files = Array.from({ length: 500 }, (_, i) => ({ name: '场景 ' + i + '.md', path: folder + '/场景 ' + i + '.md', isDirectory: false }))
const planningTitle = '第二十话 少女逃离计划'
const longTitle = '下一卷揭晓人物关系之前需要逐一确认的叙事线索和章节安排'
const readPaths: string[] = []
let revision = 1
let saved = ''
const views: Record<string, unknown> = {}
const listeners = new Set<(event: unknown) => void>()
window.electronAPI = {
  getProjectUIState: async () => ({}),
  patchProjectUIState: async (_root: string, patch: object) => ({ ...patch, editorViewStates: views }),
  patchProjectEditorViewState: async (_root: string, path: string, state: unknown) => {
    views[path] = state
    return { editorViewStates: views }
  },
  readManuscriptDraft: async () => null,
  saveManuscriptDraft: async () => null,
  saveManuscript: async (path: string, content: string, digest: string) => {
    if (path !== files.at(-1)!.path || digest !== String(revision)) throw new Error('Wrong save target or version')
    saved = content
    return { projectRef: root, resourceId: path, digest: String(++revision), content }
  },
  getDirectoryTree: async () => [
    { name: '长篇', path: folder, isDirectory: true, children: [
      { name: '第一卷', path: folder + '/第一卷', isDirectory: true, children: [] },
      ...files,
    ] },
    { name: planningTitle, path: '/backstage/' + planningTitle, isDirectory: true, children: [] },
    { name: longTitle + '.md', path: '/backstage/' + longTitle + '.md', isDirectory: false },
  ],
  readManuscript: async (path: string, _root: string, known?: string) => {
    const result = { projectRef: root, resourceId: path, digest: String(revision) }
    if (known === result.digest) return { ...result, status: 'unchanged' }
    readPaths.push(path)
    return { ...result, status: 'updated', content: '版本 ' + revision + '\n\n' + '人物走进书店，读到那封来信。\n\n'.repeat(18) }
  },
  onAiResourceChanged: (listener: (event: unknown) => void) => { listeners.add(listener); return () => listeners.delete(listener) },
} as unknown as Window['electronAPI']
declare global { interface Window { verifyDisplayPerformance: () => Promise<unknown> } }
const tick = () => new Promise(resolve => setTimeout(resolve, 150))
const until = async (condition: () => boolean, message: string) => {
  const start = performance.now()
  while (!condition()) { if (performance.now() - start > 8000) throw new Error(message); await tick() }
}
function measureEditorUpdates() {
  const host = document.createElement('div')
  document.body.append(host)
  const props = {
    content: ('正文段落。'.repeat(20) + '\r\n').repeat(5000),
    preferences: DEFAULT_WRITING_PREFERENCES, rootPath: null, filePath: null, onChange: () => {},
  }
  const adapter = new CodeMirrorAdapter(host, props, () => {})
  const doc = adapter.view.state.doc
  const slice = doc.sliceString
  let fullReads = 0
  try {
    adapter.update(props)
    doc.sliceString = function (from, to, separator) {
      if (from === 0 && to === doc.length) fullReads++
      return slice.call(this, from, to, separator)
    }
    const updates = 30
    const start = performance.now()
    for (let i = 0; i < updates; i++) adapter.update({ ...props, onSelectionCount: () => {} })
    const elapsedMs = +(performance.now() - start).toFixed(2)
    if (fullReads) throw new Error('Unchanged editor updates serialized the document ' + fullReads + ' times')
    return { codeUnits: props.content.length, updates, fullReads, elapsedMs }
  } finally {
    doc.sliceString = slice
    adapter.destroy()
    host.remove()
  }
}

const app = createRoot(document.getElementById('root')!)
function Fixture() {
  const doc = useManuscript(root, () => {}, 'backstage')
  const [tab, setTab] = useState('backstage')
  return <div className="app-shell flex" style={{ height: 760 }}>
    <WorkbenchCompanion value={tab} visible fullPage={false} collapsed={false} onChange={setTab} onCollapse={() => {}} panels={[
      { id: 'chat', label: '写作助手', icon: null, content: null },
      { id: 'annotations', label: '批注', icon: null, content: null },
      { id: 'backstage', label: '幕后企划', icon: null, content: <BackstagePanel rootPath={root} doc={doc} active={tab === 'backstage'} /> },
    ]} />
  </div>
}

window.verifyDisplayPerformance = async () => {
  applyAppTheme('cobalt-hour')
  flushSync(() => app.render(<Fixture />))
  document.querySelector<HTMLElement>('#workbench-companion')!.style.width = '280px'
  const button = (label: string) => Array.from(document.querySelectorAll('button')).find(element =>
    element.getAttribute('aria-label') === label || element.textContent?.trim() === label)
  const reading = () => document.querySelector('[aria-label="幕后企划 Markdown 原文"]')
  const title = () => document.querySelector('#companion-panel-backstage header h2')?.textContent
  const selectedFile = files[files.length - 1]
  const selectedLabel = selectedFile.name.replace(/\.md$/, '')
  const expectReads = (...paths: string[]) => {
    if (readPaths.length !== paths.length || readPaths.some((path, index) => path !== paths[index])) {
      throw new Error('Unexpected document reads: ' + JSON.stringify(readPaths))
    }
  }
  await until(() => Boolean(button(longTitle)), 'Reader did not load the project tree')
  const iconStarts = ['长篇', planningTitle, longTitle].map(name => button(name)!.querySelector('svg')!.getBoundingClientRect().left)
  if (Math.max(...iconStarts) - Math.min(...iconStarts) > 1) throw new Error('Folder and document icons are not aligned')
  const arrow = button('进入长篇')!
  if (arrow.textContent !== String(files.length + 1) || button('进入' + planningTitle)?.textContent !== '0') {
    throw new Error('Folder navigation must show the direct child count')
  }
  if (arrow.getBoundingClientRect().left < button('长篇')!.getBoundingClientRect().right) throw new Error('Directory navigation is not on the right')
  const longLabel = button(longTitle)!.querySelector<HTMLElement>('.backstage-panel-label')!
  if (longLabel.scrollWidth <= longLabel.clientWidth || getComputedStyle(longLabel).textOverflow !== 'ellipsis') {
    throw new Error('Long names do not truncate at the sidebar width')
  }
  if (title() || button('返回')) throw new Error('Project root shows a redundant navigation header')
  if (button('连续阅读')) throw new Error('Project root offers continuous reading')
  arrow.click()
  await until(() => Boolean(button(selectedLabel)), 'Reader did not list the folder files')
  if (button('连续阅读')) throw new Error('Folder offers continuous reading')
  button('进入第一卷')!.click()
  await until(() => title() === '第一卷' && !button(selectedLabel), 'Reader did not navigate to the nested folder')
  button('返回')!.click()
  await until(() => title() === '长篇' && Boolean(button(selectedLabel)), 'Back did not return to the parent folder')
  expectReads()
  button(selectedLabel)!.click()
  await until(() => reading()?.textContent?.includes('版本 1') === true, 'Selected file did not load')
  expectReads(selectedFile.path)
  revision++
  for (const listener of listeners) listener({ projectRef: root, scope: 'workspace', resourceId: selectedFile.path })
  await until(() => reading()?.textContent?.includes('版本 2') === true, 'Changed selected file stayed stale')
  const editor = reading() as HTMLElement
  editor.focus()
  document.execCommand('insertText', false, '补充设定')
  await tick()
  const scroller = () => document.querySelector<HTMLElement>('.companion-backstage .cm-scroller')!
  scroller().scrollTop = 240
  await tick()
  const position = scroller().scrollTop
  if (position < 100) throw new Error('Planning document did not scroll')
  button('写作助手')!.click()
  await until(() => !reading() && saved.includes('补充设定'), 'Hidden planning edits did not auto-save')
  button('批注')!.click()
  await tick()
  button('幕后企划')!.click()
  await until(() => title() === selectedLabel && Math.abs(scroller().scrollTop - position) < 3, 'Planning position lost')
  button('返回')!.click()
  await until(() => Boolean(button(selectedLabel)) && !reading(), 'Back did not return to the folder listing')
  expectReads(selectedFile.path, selectedFile.path)
  button('返回')!.click()
  await until(() => Boolean(button('长篇')), 'Back did not return to the planning root')
  button('长篇')!.click()
  await until(() => Boolean(reading()), 'The folder name did not open its document')
  expectReads(selectedFile.path, selectedFile.path, folder)
  button('返回')!.click()
  await until(() => Boolean(button(planningTitle)), 'Back from folder document did not return to the planning root')
  const counts = []
  for (const units of [1000, 100_000, 1_000_000, 4_000_000, 8_000_000]) {
    const content = '中😀 \r\n'.repeat(Math.ceil(units / 6))
    const elapsed = []
    for (let run = 0; run < 30; run++) { const began = performance.now(); characterCount(content); writingSourceLineCount(content); elapsed.push(performance.now() - began) }
    elapsed.sort((a, b) => a - b)
    counts.push({ codeUnits: content.length, p50Ms: +elapsed[15].toFixed(2), p95Ms: +elapsed[28].toFixed(2) })
  }
  return { listedFiles: files.length, reads: readPaths.length, editor: measureEditorUpdates(), counts }
}
