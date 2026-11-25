import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { PlotSketchReader } from '../../src/renderer/src/features/plot/PlotSketchReader'
import { PlotSketchWorkspace } from '../../src/renderer/src/features/plot/PlotSketchWorkspace'
import { usePlotNavigation } from '../../src/renderer/src/features/plot/usePlotNavigation'
import { characterCount } from '../../src/shared/character-count'
import { writingSourceLineCount } from '../../src/renderer/src/components/writing-layout'
import type { ProjectResourceSnapshot } from '../../src/shared/project-ref'
import type { PlotSketchLibrary } from '../../src/shared/app-contracts'
import '../../src/renderer/src/styles/documents.css'
import '../../src/renderer/src/styles/ui.css'

const root = 'project_performance'
const library: ProjectResourceSnapshot<PlotSketchLibrary> = {
  projectRef: root, resourceId: 'plot-library', revision: 1,
  chains: [{ id: 'chain_long', title: '长链', sketchIds: Array.from({ length: 500 }, (_, i) => `sketch_${i}`), digest: 'chain' }],
  sketches: Array.from({ length: 500 }, (_, i) => ({ id: `sketch_${i}`, title: `草图 ${i}`, displayTitle: '', chainId: 'chain_long', type: '剧情', path: `/sketch/长链/草图 ${i}.md`, contentRevision: 'v1', digest: `d${i}`, excerpt: '预览', updatedAt: '', createdAt: '' })),
}
let reads = 0
let currentLibrary = library
let setFixtureActive: (value: boolean) => void
let setFixtureLibrary: (value: typeof library) => void
let setFullPage: (value: boolean) => void
window.electronAPI = {
  getProjectUIState: async () => ({}),
  patchProjectEditorViewState: async () => ({}),
  plotSketchRead: async (_root, id) => { reads++; return { ...currentLibrary.sketches.find(item => item.id === id)!, projectRef: root, resourceId: id, revision: currentLibrary.revision, content: '# 段落\n\n版本 ' + currentLibrary.revision + '\n\n' + '人物走进书店，读到那封来信。\n\n'.repeat(18) } },
  plotSketchSearch: async () => ({ projectRef: root, resourceId: 'plot-library', revision: 1, ids: ['sketch_5'] }),
  reportError: async () => {},
  getDirectoryTree: async () => [],
  onAiResourceChanged: () => () => {},
  readEditorDraft: async () => null,
  saveEditorDraft: async () => {},
} as unknown as Window['electronAPI']
declare global { interface Window { verifyDisplayPerformance: () => Promise<unknown>; verifyFullPagePerformance: () => Promise<unknown> } }
const tick = () => new Promise(resolve => setTimeout(resolve, 150))
const until = async (condition: () => boolean, message: string) => {
  const start = performance.now()
  while (!condition()) { if (performance.now() - start > 8000) throw new Error(message); await tick() }
}
const click = (label: string) => (Array.from(document.querySelectorAll('button')).find(button => button.textContent?.trim() === label) as HTMLButtonElement).click()
const appRoot = createRoot(document.getElementById('root')!)
function Fixture() {
  const [value, setValue] = useState(library)
  const [active, setActive] = useState(true)
  const [fullPage, changeFullPage] = useState(false)
  const { workspace } = usePlotNavigation(root, false, () => true)
  setFullPage = changeFullPage
  setFixtureActive = setActive
  setFixtureLibrary = setValue
  return <div style={{ width: fullPage ? 900 : 380, height: 700, display: active ? 'flex' : 'none' }}>{fullPage
    ? <PlotSketchWorkspace {...workspace} library={value} scope={{ kind: 'chain', chainId: 'chain_long' }} />
    : <PlotSketchReader rootPath={root} library={value} active={active} />}</div>
}
window.verifyFullPagePerformance = async () => {
  const check = (condition: boolean, message: string) => { if (!condition) throw new Error(message) }
  flushSync(() => setFullPage(true)); await tick()
  const before = reads
  click('连续阅读'); await tick(); await tick()
  check(document.querySelectorAll('.plot-reader-continuous').length > 0 && document.querySelectorAll('.plot-reader-continuous').length <= 12 && reads - before <= 12, 'Full-page long chain must retain bounded reads/DOM')
  const list = document.querySelector('[data-reading-window]')!.parentElement!.parentElement as HTMLDivElement
  check(list.clientHeight > 0 && list.scrollHeight > list.clientHeight, 'Full-page viewport must be scrollable')
  list.scrollTop = 60_000; list.dispatchEvent(new Event('scroll')); await tick(); await tick()
  await until(() => document.querySelector('.plot-reader-continuous')?.getAttribute('data-reading-sketch') !== 'sketch_0', 'Full-page scroll did not advance resource window')
  await until(() => {
    const rows = Array.from(document.querySelectorAll('.plot-reader-continuous'))
    return rows.length > 0 && rows.every((row, index) => row.textContent?.includes('版本 2') && (!index || row.getBoundingClientRect().top >= rows[index - 1].getBoundingClientRect().bottom - 1))
  }, 'Loaded full-page bodies must be measured without overlap')
  await tick()
  const top = list.scrollTop
  const title = document.querySelector('.plot-reader-continuous-title') as HTMLButtonElement
  const target = title.textContent
  title.click(); await tick(); await tick()
  check(document.querySelector<HTMLInputElement>('[aria-label="草图标题"]')?.value === target, 'Full-page scrolled resource navigation')
  click('返回“长链”'); await tick(); await tick()
  await until(() => document.querySelectorAll('.plot-reader-continuous').length > 0, 'Full-page back left an empty viewport')
  check(list.isConnected && Math.abs(list.scrollTop - top) < 2, `Full-page back scroll: ${top} -> ${list.scrollTop}`)
  check(!performance.getEntriesByType('resource').some(entry => /WritingEditor|monaco|editor\.worker/.test(entry.name)), 'Full-page first read-only display must not load Monaco')
  return { mountedBodies: document.querySelectorAll('.plot-reader-continuous').length, reads: reads - before, retainedScrollTop: list.scrollTop }
}
flushSync(() => appRoot.render(<Fixture />))
window.verifyDisplayPerformance = async () => {
  click('长链500 张草图'); await tick()
  const start = performance.now()
  click('连续阅读'); await tick(); await tick()
  const sample = { sketches: 500, reads, mountedBodies: document.querySelectorAll('.plot-reader-continuous').length, elapsedMs: Math.round(performance.now() - start), domNodes: document.querySelectorAll('*').length }
  const check = (condition: boolean, message: string) => { if (!condition) throw new Error(message) }
  check(sample.reads > 0 && sample.reads <= 12 && sample.mountedBodies <= 12, 'Long chain must only load/mount the viewport and prefetch window')
  const list = document.querySelector('.plot-reader-list') as HTMLDivElement
  list.scrollTop = 60_000; list.dispatchEvent(new Event('scroll')); await tick(); await tick()
  check(document.querySelector('.plot-reader-continuous')?.getAttribute('data-reading-sketch') !== 'sketch_0', 'Scroll must advance the visible resource window')
  check(reads <= 24 && document.querySelectorAll('.plot-reader-continuous').length <= 12, 'Scrolling must retain bounded loads and DOM')
  await until(() => {
    const rows = Array.from(document.querySelectorAll('.plot-reader-continuous'))
    return rows.length > 0 && rows.every(row => row.textContent?.includes('版本 1'))
  }, 'Scrolled reading window did not finish loading')
  await tick()
  const top = list.scrollTop
  const visibleTitle = document.querySelector('.plot-reader-continuous-title') as HTMLButtonElement
  const target = visibleTitle.textContent
  visibleTitle.click(); await tick(); await tick()
  check(document.querySelector('h1')?.textContent === target, 'Open scrolled sketch')
  ;(document.querySelector('[aria-label="下一张草图"]') as HTMLButtonElement).click(); await tick()
  check(document.querySelector('h1')?.textContent !== target, 'Next sketch navigation')
  click('返回“长链”'); await tick(); await tick()
  check(document.querySelector('.plot-reader-list') === list && Math.abs(list.scrollTop - top) < 2, `Back must retain the same list and scroll position: ${top} -> ${list.scrollTop}, same node ${document.querySelector('.plot-reader-list') === list}`)
  await until(() => {
    const rows = Array.from(document.querySelectorAll('.plot-reader-continuous'))
    return rows.length > 0 && rows.every(row => row.textContent?.includes('版本 1'))
  }, 'Returned reading window did not finish loading')
  await tick()
  const beforeHide = reads, hiddenBody = list.textContent
  flushSync(() => setFixtureActive(false))
  currentLibrary = { ...library, revision: 2, sketches: library.sketches.map(item => ({ ...item, contentRevision: 'v2', digest: `${item.digest}_v2` })) }
  flushSync(() => setFixtureLibrary(currentLibrary)); await tick(); await tick()
  check(reads === beforeHide && list.textContent === hiddenBody, 'Hidden reader must pause reads and body derivation')
  flushSync(() => setFixtureActive(true)); await tick(); await tick()
  check(reads > beforeHide && reads - beforeHide <= 12 && list.textContent?.includes('版本 2'), 'Reactivation must refresh visible bodies only')
  check(Math.abs(list.scrollTop - top) < 2, `Hide/show must restore scroll: ${top} -> ${list.scrollTop}`)
  check(!performance.getEntriesByType('resource').some(entry => /WritingEditor|monaco|editor\.worker/.test(entry.name)), 'First read-only display must not load Monaco')
  const counts = []
  for (const units of [1000, 100_000, 1_000_000, 4_000_000, 8_000_000]) {
    const content = '中😀 \r\n'.repeat(Math.ceil(units / 6))
    const elapsed = []
    for (let run = 0; run < 30; run++) { const began = performance.now(); characterCount(content); writingSourceLineCount(content); elapsed.push(performance.now() - began) }
    elapsed.sort((a, b) => a - b)
    counts.push({ codeUnits: content.length, p50Ms: +elapsed[15].toFixed(2), p95Ms: +elapsed[28].toFixed(2) })
  }
  return { sample, finalReads: reads, retainedScrollTop: list.scrollTop, counts, verified: ['bounded viewport', 'next/back navigation', 'hidden pause/reactivation', 'scroll retention', 'read-only without Monaco'] }
}
