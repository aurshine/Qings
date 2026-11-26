import '../../src/renderer/src/styles/index.css'
import '../../src/renderer/src/components/markdown-editor/editor-theme.css'
import { CodeMirrorAdapter } from '../../src/renderer/src/components/markdown-editor/CodeMirrorAdapter'
import { sourceLineRange } from '../../src/renderer/src/components/markdown-editor/editor-contract'
import { editorSource } from '../../src/renderer/src/components/markdown-editor/source-text'
import { DEFAULT_WRITING_PREFERENCES } from '../../src/shared/manuscript'
import { undo, redo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { SearchQuery, setSearchQuery, findNext } from '@codemirror/search'
import type { MarkdownEditorProps } from '../../src/renderer/src/components/markdown-editor/editor-contract'
import { appThemes, applyAppTheme } from '../../src/renderer/src/themes/appThemes'
import { writingLayoutOptions, writingLayoutStyle } from '../../src/renderer/src/components/writing-layout'
import type { SelectedTextContext } from '../../src/renderer/src/global'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { MarkdownEditor } from '../../src/renderer/src/components/markdown-editor/MarkdownEditor'

const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message) }
const tick = () => new Promise(resolve => setTimeout(resolve, 40))

export function mountLongDocument() {
  const host = document.getElementById('root')!
  const root = createRoot(host)
  Object.assign(host.style, { width: '800px', height: '600px' })
  flushSync(() => root.render(createElement(MarkdownEditor, {
    content: '长文档滚动条测试\n'.repeat(1000), rootPath: null, filePath: '/fiction/长文档.md',
    preferences: DEFAULT_WRITING_PREFERENCES, onChange: () => {},
  })))
  return () => {
    root.unmount()
    host.style.cssText = 'height: 100vh'
  }
}

let referencePreview: CodeMirrorAdapter | null = null
export async function verifyReferenceAppearance() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  const content = '12131\n\n' + '引用背景应该跟随文字自动换行。'.repeat(4) + '\n短行'
  for (const theme of ['ia-light', 'velvet-plum']) for (const width of [800, 360]) {
    setPreviewTheme(theme)
    Object.assign(host.style, { width: `${width}px`, height: '800px', fontSize: '24px', lineHeight: '40px' })
    const adapter = new CodeMirrorAdapter(host, { content, rootPath: null, filePath: '/fiction/引用.md', preferences: DEFAULT_WRITING_PREFERENCES, onChange: () => {} }, () => {})
    referencePreview = adapter
    adapter.view.dispatch({ selection: { anchor: 0, head: content.length } })
    adapter.setReference(adapter.selectSourceLines())
    adapter.view.dispatch({ selection: { anchor: 0 } })
    await tick(); await tick()
    const marks = Array.from(host.querySelectorAll<HTMLElement>('.selected-text-highlight'))
    check(marks.length === 3 && marks.every(mark => mark.tagName === 'SPAN' && !mark.classList.contains('cm-line')), 'Reference painted line backgrounds or highlighted the empty line')
    for (const mark of marks) {
      const text = document.createRange(); text.selectNodeContents(mark)
      const textRects = Array.from(text.getClientRects()).filter(rect => rect.width > 0)
      const boxes = Array.from(mark.getClientRects())
      check(boxes.length === textRects.length && boxes.every((box, index) => Math.abs(box.left - textRects[index].left) < 1 && Math.abs(box.right - textRects[index].right) < 1), 'Reference background extends past its text')
    }
    check(marks[0].getBoundingClientRect().width < marks[0].closest('.cm-line')!.getBoundingClientRect().width / 2, 'Short reference filled the rest of the line')
    check(marks[1].getClientRects().length > 1, 'Long reference did not wrap into text-sized fragments')
    if (theme === 'velvet-plum' && width === 360) break
    adapter.destroy(); referencePreview = null
  }
  return 'Verified text-width reference backgrounds for short/multiple/wrapped lines and blank lines at 360/800px in light/dark themes.'
}
export function finishReferenceAppearance() {
  referencePreview?.destroy(); referencePreview = null
  document.getElementById('root')!.removeAttribute('style')
}

export async function verifyLiveReferences() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  for (const separator of ['\n', '\r\n', '\r']) for (const header of ['', '---\ntype: 正文\n---\n']) {
    const prefix = header.replaceAll('\n', separator)
    let context: SelectedTextContext | null = null
    let props: MarkdownEditorProps = { content: prefix + ['前文', '重复😀正文', '重复😀正文', '后文'].join(separator), rootPath: null, filePath: '/fiction/test.md', preferences: DEFAULT_WRITING_PREFERENCES,
      onChange: content => { props = { ...props, content } },
      onSelectedTextChange: value => { context = value; props = { ...props, selectedTextContext: value } } }
    const adapter = new CodeMirrorAdapter(host, props, () => {})
    try {
      const view = adapter.view
      const first = header ? 5 : 2
      view.dispatch({ selection: { anchor: view.state.doc.line(first).from + 1 } })
      context = adapter.selectSourceLines()!
      check(context.sourcePath === props.filePath, 'Editor selection lost its source resource path')
      props = { ...props, selectedTextContext: context }
      adapter.update(props)
      const sequence = context.sequence
      const inspect = async (expected: string | null, offset?: number) => {
        adapter.update(props); adapter.update(props)
        await tick()
        const highlights = Array.from(host.querySelectorAll('.selected-text-highlight'))
        if (expected === null) check(context === null && highlights.length === 0, 'Cleared reference left stale data or highlights: ' + JSON.stringify({ context, highlights: highlights.length, content: props.content }))
        else {
          check(context?.text === expected && context.sequence === sequence, 'Reference did not follow edits or changed selection identity: ' + JSON.stringify(context))
          check(props.content.slice(context!.startOffset, context!.endOffset) === expected, 'Reference UTF-16 source offsets drifted')
          check(highlights.length === context!.limit && highlights.map(line => line.textContent).join(separator) === expected, 'Reference highlight and text disagree')
          if (offset) check(context!.offset === offset, 'Reference source line did not follow insertion')
        }
      }
      await inspect('重复😀正文', first)
      const edit = (from: number, to: number, insert = '') => view.dispatch({ changes: { from, to, insert } })
      edit(view.state.doc.line(first).from + 2, view.state.doc.line(first).from + 2, '新增')
      await inspect('重复新增😀正文')
      check(undo(view), 'Reference edit could not undo'); await inspect('重复😀正文')
      check(redo(view), 'Reference edit could not redo'); await inspect('重复新增😀正文')
      edit(view.state.doc.line(first).from + 2, view.state.doc.line(first).from + 4)
      await inspect('重复😀正文')
      // Insert a line before the reference, including YAML-like body text and CRLF offsets.
      edit(view.state.doc.line(first - 1).from, view.state.doc.line(first - 1).from, '插入' + separator)
      await inspect('重复😀正文', first + 1)
      edit(view.state.doc.length, view.state.doc.length, '末尾')
      await inspect('重复😀正文')
      let line = view.state.doc.line(first + 1)
      edit(line.from, line.from, '首')
      await inspect('首重复😀正文')
      line = view.state.doc.line(first + 1)
      edit(line.to, line.to, '尾')
      await inspect('首重复😀正文尾')
      line = view.state.doc.line(first + 1)
      edit(line.from, line.to, '替换' + separator + '第二行')
      await inspect('替换' + separator + '第二行')
      // External updates use the same anchors, rather than finding duplicate text.
      props = { ...props, content: props.content.replace('替换', '外部替换') }
      adapter.update(props)
      await inspect('外部替换' + separator + '第二行')
      props = { ...props, content: props.content.replace('前文', '新增外部' + separator + '前文') }
      adapter.update(props)
      await inspect('外部替换' + separator + '第二行', first + 2)
      // A metadata-only refresh must not leave old source offsets behind.
      if (header) {
        props = { ...props, content: props.content.replace('type: 正文', 'type: 正文\nextra: 值'.replaceAll('\n', separator)) }
        adapter.update(props)
        await inspect('外部替换' + separator + '第二行', first + 3)
      }
      const startLine = view.state.doc.line(context!.offset), endLine = view.state.doc.line(context!.offset + context!.limit - 1)
      edit(startLine.from, endLine.to)
      await inspect(null)
      check(undo(view), 'Deleting reference text could not undo'); await inspect(null)
      view.dispatch({ selection: { anchor: view.state.doc.line(first + 2).from } })
      context = adapter.selectSourceLines()!
      props = { ...props, selectedTextContext: context }; adapter.update(props)
      context = null; props = { ...props, selectedTextContext: null }
      await inspect(null)
      view.dispatch({ selection: { anchor: view.state.doc.line(first + 2).from } })
      context = adapter.selectSourceLines()!
      props = { ...props, selectedTextContext: context }; adapter.update(props)
      // Replacing a wider area cannot reliably identify the former subrange.
      edit(view.state.doc.line(context!.offset - 1).from, view.state.doc.length, '完全重写')
      await inspect(null)
    } finally { adapter.destroy() }
  }
  return 'Verified live reference data/highlights, typing at edges, multiline replacement, delete/undo, cancellation, ambiguous replacement, duplicate text, external/metadata updates and LF/CRLF/CR.'
}

export async function verifyReopenedPosition() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  Object.assign(host.style, { width: '650px', height: '400px' })
  for (const separator of ['\n', '\r\n', '\r']) for (const readOnly of [false, true]) {
    const header = '---\ntype: 正文\n---\n'
    const props: MarkdownEditorProps = { content: (header + '正文段落\n'.repeat(100)).replaceAll('\n', separator), rootPath: null, readOnly, preferences: DEFAULT_WRITING_PREFERENCES, onChange: () => { throw new Error('Position restoration changed content') } }
    let adapter = new CodeMirrorAdapter(host, props, () => {})
    try {
      const firstBody = header.length
      const end = adapter.view.state.doc.length
      for (const [anchor, head] of [[firstBody, end], [end, firstBody], [firstBody + 1, firstBody + 3]]) {
        adapter.view.dispatch({ selection: { anchor, head } })
        await tick()
        adapter.view.scrollDOM.scrollTop = 200
        const saved = adapter.savePosition()
        check(adapter.view.state.selection.main.anchor === anchor && adapter.view.state.selection.main.head === head, 'Saving position altered the active selection')
        adapter.destroy()
        let count = -1
        adapter = new CodeMirrorAdapter(host, { ...props, onSelectionCount: value => { count = value } }, () => {})
        adapter.view.lineBlockAtHeight(0) // Flush initial layout in the hidden window.
        adapter.restorePosition(saved)
        adapter.view.lineBlockAtHeight(0)
        await tick(); await tick()
        check(adapter.view.state.selection.main.empty && adapter.view.state.selection.main.head === head, 'Reopening restored a selection instead of the cursor')
        check(count <= 0 && adapter.view.scrollDOM.scrollTop > 0, 'Reopening lost scroll position or reported selected text: ' + JSON.stringify({ count, saved, scrollTop: adapter.view.scrollDOM.scrollTop, separator, readOnly }))
        // Records already on disk may still contain a full-document selection.
        adapter.restorePosition({ ...saved, headLine: 104, headColumn: 0 })
        check(adapter.view.state.selection.main.empty && adapter.view.state.selection.main.head === end, 'Stored full selection was restored on opening')
      }
      adapter.restorePosition({ format: 'body-lines-v1', headLine: 1, headColumn: 0, scrollTop: 0 })
      check(adapter.view.state.selection.main.empty && adapter.view.state.selection.main.head === 0, 'Restored cursor missed the first body line')
    } finally { adapter.destroy() }
  }
  host.removeAttribute('style')
  return 'Verified reopening restores cursor and scroll without full/partial selections, including stored selections, reverse selections, read-only, YAML-like body text and LF/CRLF/CR.'
}

export async function verifyExternalViewport() {
  for (const separator of ['\n', '\r\n', '\r']) await verifyExternalViewportCase(separator)
  return 'Verified external refresh preserves long wrapped-document reading position, separate edits, insert/delete/append, YAML-like body text, LF/CRLF/CR, offscreen cursor, history boundary and short replacement.'
}

async function verifyExternalViewportCase(separator: string) {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  Object.assign(host.style, { width: '650px', height: '600px', fontSize: '24px', lineHeight: '40px' })
  const source = ('---\ntype: 正文\n---\n' + Array.from({ length: 1200 }, (_, i) => `第${i + 1}段：${'这是一段自动换行的正文。'.repeat(i % 4 + 1)}`).join('\n')).replaceAll('\n', separator)
  let changes = 0
  let props: MarkdownEditorProps = { content: source, rootPath: null, preferences: { ...DEFAULT_WRITING_PREFERENCES, typewriterScroll: true }, onChange: () => { changes++ } }
  const adapter = new CodeMirrorAdapter(host, props, () => {})
  try {
    const view = adapter.view
    view.focus()
    view.dispatch({ selection: { anchor: view.state.doc.line(903).from } })
    await tick()
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(403).from, { y: 'start' }) })
    await tick(); await tick()
    const visible = () => {
      const rect = view.scrollDOM.getBoundingClientRect()
      const pos = view.posAtCoords({ x: rect.left + 80, y: rect.top + 20 })!
      const line = view.state.doc.lineAt(pos)
      return { text: line.text, top: view.coordsAtPos(line.from)!.top }
    }
    const update = async (content: string, label: string) => {
      const before = visible()
      props = { ...props, content: content.replace(/\r\n?|\n/g, separator) }
      adapter.update(props)
      await tick(); await tick(); await tick()
      const after = visible()
      check(before.text === after.text && Math.abs(before.top - after.top) < 2, `${label} moved reading position: ${JSON.stringify({ before, after })}`)
      check(!undo(view), 'External content retained stale local undo history')
    }
    await update(source.replace('第1100段：', '第1100段：外部修改'), 'Edit below viewport')
    await update(props.content.replace('第100段：', '插入的新段落\n'.repeat(80) + '第100段：'), 'Insert above viewport')
    await update(props.content.replace(('插入的新段落' + separator).repeat(80), ''), 'Delete above viewport')
    await update(props.content + '\n追加段落', 'Append')
    await update(props.content.replace('第100段：', '第100段：修改\n新增一段\n').replace('第1100段：', '第1100段：再次修改'), 'Separate edits around viewport')
    check(view.state.doc.lineAt(view.state.selection.main.head).text.startsWith('第900段：'), 'External update lost offscreen cursor')
    check(changes === 0, 'External refresh fed content back into local saving')
    adapter.update({ ...props, content: '缩短后的正文' })
    await tick(); await tick()
    check(view.state.selection.main.head <= view.state.doc.length && view.scrollDOM.scrollTop < 100, 'Short replacement did not clamp viewport and cursor')
  } finally { adapter.destroy(); host.removeAttribute('style') }
}

export async function verifyLineSpacing() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  for (const metadata of ['', '---\ntype: 正文\n---\n']) {
    let props: MarkdownEditorProps = { content: metadata + '第一行\n第二行\n\n' + '自动换行的正文。'.repeat(12) + '\n末行', rootPath: null, preferences: { ...DEFAULT_WRITING_PREFERENCES, showLineNumbers: true }, onChange: () => {} }
    const adapter = new CodeMirrorAdapter(host, props, () => {})
    try {
      for (const showLineNumbers of [true, false]) for (const font of ['serif', 'sans'] as const) for (const lineHeight of [1.2, 2.5, 1.6]) {
        props = { ...props, preferences: { ...props.preferences, font, fontSize: 24, lineHeight, showLineNumbers } }
        Object.assign(host.style, writingLayoutStyle(props.content, props.preferences), { width: '420px', height: '800px' })
        adapter.update(props)
        await document.fonts.ready
        await tick()
        adapter.view.coordsAtPos(metadata.length)
        const expected = Math.round(24 * lineHeight)
        const lines = Array.from(host.querySelectorAll<HTMLElement>('.cm-content > .cm-line'))
        check(lines.length === (metadata ? 8 : 5), 'Line spacing lost body lines')
        for (const [index, element] of lines.entries()) {
          check(getComputedStyle(element).lineHeight === `${expected}px`, `Body line ${index + 1} ignored line spacing ${lineHeight}`)
          const rect = element.getBoundingClientRect()
          if (!metadata || index >= 3) check(index === (metadata ? 6 : 3) ? rect.height >= expected * 2 : Math.abs(rect.height - expected) < 1, 'Blank/plain/wrapped line height does not follow preferences')
          if (index > 0) check(Math.abs(rect.top - lines[index - 1].getBoundingClientRect().bottom) < 1, 'Body lines overlap or have unexpected spacing')
          if (showLineNumbers) {
            const number = Array.from(host.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')).find(item => !item.style.visibility && item.textContent === String(index + 1))!
            const gutter = number.getBoundingClientRect()
            check(Math.abs(gutter.top - rect.top) < 1 && Math.abs(gutter.height - rect.height) < 1, 'Line number and body geometry disagree after spacing update')
          }
        }
      }
    } finally { adapter.destroy(); host.removeAttribute('style') }
  }
  return 'Verified live line spacing changes for plain, blank and wrapped body lines, gutter alignment, YAML-like body text, serif/sans fonts and hidden gutters.'
}

export async function verifyGutterWidth() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  const measurements: unknown[] = []
  for (const font of ['serif', 'sans'] as const) {
    const preferences = { ...DEFAULT_WRITING_PREFERENCES, font, fontSize: 30, showLineNumbers: true }
    const layout = writingLayoutOptions('', preferences)
    Object.assign(host.style, { fontSize: '30px', fontFamily: layout.fontFamily, lineHeight: `${layout.lineHeight}px`, height: '600px', width: '1000px' })
    let baseline: number[] | undefined
    for (const count of [2, 9, 10, 99, 100, 999, 1000, 9999]) for (const metadata of ['', '正文\n']) {
      const props: MarkdownEditorProps = { content: metadata + Array(count - (metadata ? 1 : 0)).fill('正文。').join('\n'), filePath: count % 2 ? '第1话 标题.md' : '第10话 标题.md', rootPath: null, preferences, onChange: () => {} }
      const adapter = new CodeMirrorAdapter(host, props, () => {})
      await tick()
      adapter.view.coordsAtPos(metadata.length)
      const number = Array.from(host.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')).find(element => !element.style.visibility && element.textContent === '1')!
      const range = document.createRange(); range.selectNodeContents(number)
      const offsets = [range.getBoundingClientRect().left, adapter.view.contentDOM.getBoundingClientRect().left].map(value => value - host.getBoundingClientRect().left)
      measurements.push({ font, count, metadata: !!metadata, offsets })
      baseline ??= offsets
      check(offsets.every((value, index) => Math.abs(value - baseline![index]) < 1), 'Chapter gutter/text position changed with line count: ' + JSON.stringify(measurements))
      if (!metadata && count === 9999) {
        adapter.view.dispatch({ changes: { from: adapter.view.state.doc.length, insert: '\n末行。' } })
        await tick()
        adapter.view.coordsAtPos(adapter.view.state.doc.length)
        const expanded = host.querySelector<HTMLElement>('.cm-lineNumbers')!.getBoundingClientRect().width
        check(adapter.view.contentDOM.getBoundingClientRect().left - host.getBoundingClientRect().left > offsets[1] + 5, 'Five-digit body line numbers did not expand the gutter')
        adapter.view.dispatch({ changes: { from: adapter.view.state.doc.line(adapter.view.state.doc.lines).from - 1, to: adapter.view.state.doc.length } })
        await tick()
        check(host.querySelector<HTMLElement>('.cm-lineNumbers')!.getBoundingClientRect().width < expanded - 5, 'Gutter failed to shrink after returning to four digits')
      }
      adapter.update({ ...props, preferences: { ...preferences, showLineNumbers: false } })
      await tick()
      check(host.querySelector<HTMLElement>('.cm-gutters')?.getBoundingClientRect().width === 0 || !host.querySelector('.cm-gutters'), 'Hidden line numbers retained gutter space')
      adapter.destroy()
    }
  }
  host.removeAttribute('style')
  return 'Verified stable number/text positions across chapter names, 2–9999 body lines, YAML-like body text, serif/sans fonts and hidden gutters.'
}

let pasteAdapter: CodeMirrorAdapter | null = null
export function finishPastedLines() {
  pasteAdapter?.destroy(); pasteAdapter = null
  document.getElementById('root')!.removeAttribute('style')
}
export async function verifyPastedLines() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  const measure = async (adapter: CodeMirrorAdapter) => {
    await tick()
    // Public geometry reads flush CM's queued layout in a hidden test window.
    adapter.view.coordsAtPos(adapter.view.state.selection.main.head)
  }
  const paste = (adapter: CodeMirrorAdapter, text: string) => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', text)
    adapter.view.focus()
    adapter.view.contentDOM.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }))
  }
  const checkLayout = (adapter: CodeMirrorAdapter, firstBodyLine: number) => {
    const lines = Array.from(host.querySelectorAll<HTMLElement>('.cm-content > .cm-line')).slice(firstBodyLine - 1)
    const numbers = Array.from(host.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')).filter(element => !element.style.visibility && element.textContent).slice(firstBodyLine - 1)
    const count = adapter.view.state.doc.lines - firstBodyLine + 1
    check(lines.length === count && numbers.length === count, 'Pasted source lines and visible line numbers disagree')
    for (let index = 0; index < count; index++) {
      const line = lines[index].getBoundingClientRect(), number = numbers[index].getBoundingClientRect()
      check(line.height > 0, `Pasted blank line ${index + 1} collapsed to zero height`)
      check(numbers[index].textContent === String(index + firstBodyLine), 'Pasted line numbering skipped or repeated a source line')
      check(Math.abs(line.top - number.top) < 1, `Pasted line ${index + 1} and its number are misaligned: ` + JSON.stringify({ line: line.toJSON(), number: number.toJSON(), lineHeight: getComputedStyle(lines[index]).lineHeight, gutterLineHeight: getComputedStyle(numbers[index]).lineHeight }))
      if (index) check(number.top >= numbers[index - 1].getBoundingClientRect().bottom - 1, 'Pasted line number boxes overlap')
    }
    return lines
  }
  const body = '“知道了吗？”\n\n依旧没等他回答，便转过身，沿着人行道继续往前走。\n\n\n四周陆续响起几声叹息。\n \n保留\u00a0空格与 **强调**。\n'
  const clipboardTexts = ['\r\n', '\n', '\r'].map(separator => body.replaceAll('\n', separator))
  clipboardTexts.push(body.replace(/\n/g, (_, index: number) => index % 2 ? '\r\n' : '\r'))
  let lastProps: MarkdownEditorProps | undefined
  for (const separator of ['\n', '\r\n', '\r']) for (const metadata of [false, true]) for (const [index, text] of clipboardTexts.entries()) {
    const preferences = { ...DEFAULT_WRITING_PREFERENCES, font: index % 2 ? 'sans' as const : 'serif' as const, fontSize: index % 2 ? 19 : 30 }
    const layout = writingLayoutOptions('', preferences)
    Object.assign(host.style, { fontSize: `${layout.fontSize}px`, lineHeight: `${layout.lineHeight}px`, fontFamily: layout.fontFamily, width: index % 2 ? '1000px' : '320px', height: '2000px' })
    const prefix = metadata ? ['序言', '', '接续正文。', ''].join(separator) : ''
    const source = prefix + '原有前文。' + separator + '原有后文。' + separator
    const firstBodyLine = metadata ? 4 : 1
    let changed = ''
    const props: MarkdownEditorProps = { content: source, rootPath: null, filePath: '/fiction/粘贴.md', preferences, onChange: value => { changed = value } }
    const adapter = new CodeMirrorAdapter(host, props, () => {})
    const insertion = adapter.view.state.doc.line(firstBodyLine + 1).from
    adapter.view.dispatch({ selection: { anchor: insertion } })
    paste(adapter, text)
    await measure(adapter)
    // Check geometry first so the regression detects the user's visible failure.
    const lines = checkLayout(adapter, firstBodyLine)
    if (index % 2 === 0) check(lines[3].getBoundingClientRect().height > lines[1].getBoundingClientRect().height, 'Narrow paste fixture did not exercise a wrapped source line')
    check(lines[2].getBoundingClientRect().height === lines[4].getBoundingClientRect().height, 'Consecutive pasted blank lines have different heights')
    check(adapter.view.state.doc.lines === firstBodyLine + 10, 'Pasted blank or trailing lines were lost')
    const expected = prefix + '原有前文。' + separator + body.replaceAll('\n', separator) + '原有后文。' + separator
    check(changed === expected && editorSource(adapter.view.state) === expected, 'Paste changed surrounding source, metadata, spaces or document line endings')
    adapter.view.dispatch({ selection: { anchor: adapter.view.state.doc.line(firstBodyLine + 3).from } })
    check(adapter.selectSourceLines()?.offset === firstBodyLine + 3 && adapter.selectSourceLines()?.text === '依旧没等他回答，便转过身，沿着人行道继续往前走。', 'Pasted lines changed assistant source coordinates')
    check(undo(adapter.view) && editorSource(adapter.view.state) === source, 'Paste undo failed to restore the complete source')
    check(redo(adapter.view) && editorSource(adapter.view.state) === expected, 'Paste redo lost blank lines or source')
    adapter.update({ ...props, content: expected, readOnly: true })
    paste(adapter, text)
    check(editorSource(adapter.view.state) === expected, 'Read-only editor accepted pasted content')
    adapter.destroy()
    // Reopening the saved callback value must retain both source and layout.
    const reopened = new CodeMirrorAdapter(host, { ...props, content: expected }, () => {})
    await measure(reopened)
    check(editorSource(reopened.view.state) === expected, 'Reopening pasted text changed source')
    checkLayout(reopened, firstBodyLine)
    reopened.destroy()
    lastProps = { ...props, content: expected }
  }
  // Drop uses the same clipboard input boundary; exercise its actual DOM handler.
  const dropped = new CodeMirrorAdapter(host, { ...lastProps!, content: '前文\r\n后文' }, () => {})
  await measure(dropped)
  const coords = dropped.view.coordsAtPos(0)!
  const dataTransfer = new DataTransfer()
  dataTransfer.setData('Text', '第一段\n\n第二段\n')
  dropped.view.contentDOM.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: coords.left, clientY: (coords.top + coords.bottom) / 2 }))
  await measure(dropped)
  check(editorSource(dropped.view.state) === '第一段\r\n\r\n第二段\r\n前文\r\n后文', 'Dropped text did not retain blank lines in document line endings')
  checkLayout(dropped, 1)
  dropped.destroy()
  // Keep a representative paste result for the runner's screenshot.
  host.style.width = '1000px'; host.style.height = '100vh'
  setPreviewTheme('velvet-plum')
  pasteAdapter = new CodeMirrorAdapter(host, { ...lastProps!, content: '' }, () => {})
  paste(pasteAdapter, body.replaceAll('\n', '\r\n'))
  await tick()
  return 'Verified 24 paste cases across LF/CRLF/CR documents and LF/CRLF/CR/mixed clipboard text, consecutive/whitespace/trailing blank lines, wrapped text, gutter alignment, source callbacks/reopening, metadata, assistant references, undo/redo, read-only paste and text drop.'
}
// Driven by Chromium's native IME protocol, rather than synthetic composition events.
let imeAdapter: CodeMirrorAdapter | null = null
let imeReference: SelectedTextContext | null = null
let imeReferenceTracked = false
let imeChanges: string[] = []
export async function prepareNativeIME(source: string, cursor?: number) {
  imeAdapter?.destroy()
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  imeChanges = []
  imeAdapter = new CodeMirrorAdapter(host, {
    content: source, rootPath: null, filePath: '/fiction/输入.md', preferences: DEFAULT_WRITING_PREFERENCES,
    onChange: value => imeChanges.push(value),
    onSelectedTextChange: value => { imeReference = value },
  }, () => {})
  if (cursor !== undefined) imeAdapter.view.dispatch({ selection: { anchor: cursor } })
  imeReference = imeAdapter.selectSourceLines()
  imeReferenceTracked = !!imeReference
  imeAdapter.setReference(imeReference)
  imeAdapter.view.focus()
  await tick()
}
export async function inspectNativeIME() {
  await tick()
  const source = editorSource(imeAdapter!.view.state)
  if (imeReferenceTracked) {
    check(!!imeReference && source.slice(imeReference.startOffset, imeReference.endOffset) === imeReference.text, 'Native IME left stale reference text')
    check(imeAdapter!.view.dom.querySelectorAll('.selected-text-highlight').length === imeReference!.limit, 'Native IME reference highlights disappeared')
  }
  return { source, changes: imeChanges, visible: imeAdapter!.view.contentDOM.textContent }
}
export function verifyNativeIMEHistory(before: string, after: string) {
  check(undo(imeAdapter!.view) && editorSource(imeAdapter!.view.state) === before, 'Native IME undo corrupted source or metadata')
  check(redo(imeAdapter!.view) && editorSource(imeAdapter!.view.state) === after, 'Native IME redo lost committed text')
}
export function finishNativeIME() { imeAdapter?.destroy(); imeAdapter = null }
export function setPreviewTheme(id: string) {
  applyAppTheme(id)
  const host = document.getElementById('root')!
  host.style.background = 'var(--aw-bg)'
  host.style.height = '100vh'
}
let previewAdapter: CodeMirrorAdapter | null = null
export async function verifyLiveMarkdownEditor() {
  const host = document.getElementById('root')!
  host.className = 'markdown-editor markdown-editor-host'
  let changes: string[] = [], contexts: unknown[] = [], composing = false
  const props = (content: string, readOnly = false): MarkdownEditorProps => ({ content, readOnly, rootPath: null, filePath: '/fiction/章节.md', sessionId: 'verification', preferences: DEFAULT_WRITING_PREFERENCES, onChange: value => changes.push(value), onSelectedTextChange: value => contexts.push(value), onComposingChange: value => { composing = value } })
  for (const prefix of ['', '---\ntype: 剧情\n---\n', '\n---\nname: Skill\ndescription: 说明\n---\n', '---\r\ntype: 剧情\r\n---\r\n']) {
    const separator = prefix.includes('\r\n') ? '\r\n' : '\n'
    const source = prefix + '第一段。' + separator + '第二段。'
    const numbered = new CodeMirrorAdapter(host, { ...props(source), preferences: { ...DEFAULT_WRITING_PREFERENCES, showLineNumbers: true } }, () => {})
    await tick()
    const numbers = () => Array.from(host.querySelectorAll('.cm-lineNumbers .cm-gutterElement')).filter(element => (element as HTMLElement).getBoundingClientRect().height > 0 && !(element as HTMLElement).style.visibility).map(element => element.textContent).filter(Boolean)
    check(numbers().join(',') === Array.from({ length: numbered.view.state.doc.lines }, (_, index) => index + 1).join(','), 'Visible body line numbers must start at one: ' + numbers().join(','))
    const firstBodyLine = prefix ? prefix.split(separator).length : 1
    const secondBodyLine = numbered.view.state.doc.line(firstBodyLine + 1)
    numbered.view.dispatch({ selection: { anchor: secondBodyLine.from, head: secondBodyLine.to } })
    check(numbered.selectSourceLines()?.offset === firstBodyLine + 1 && numbered.selectSourceLines()?.text === '第二段。', 'Display numbering changed assistant source coordinates')
    numbered.destroy(); changes = []; contexts = []
  }
  const samples = [
    '重复的一段。\n\n重复的一段。\n',
    '---\n# 注释\nname: sample\ndescription: "说明"\nmetadata:\n  custom: "保留"\n---\n\n# 标题\n正文。\n',
    '角色说道：保留\u00a0这个空格。\n',
    '# 标题\r\n\r\n第一段。\r\n第二行。\r\n',
    '[重复][ref]\n\n[ref]: https://example.com "标题"\n\n未知 <custom>文字</custom>。\n',
    '---\nname: 未闭合 YAML\n# 仍可修复\n',
  ]
  for (const source of samples) {
    const adapter = new CodeMirrorAdapter(host, props(source), () => {})
    await tick()
    check(editorSource(adapter.view.state) === source, 'Opening changed original Markdown')
    check(changes.length === 0, 'Opening became a user edit')
    if (source.includes('name: sample')) check(host.textContent?.includes('name: sample'), 'YAML-like body text was hidden')
    adapter.view.dispatch({ changes: { from: adapter.view.state.doc.length, insert: '编辑' } })
    check(changes.at(-1) === source + '编辑', 'Editing lost untouched source, YAML, spaces, links or line endings')
    changes = []; adapter.destroy()
  }
  const yamlLikeBody = '---\nname: body-name\n---\n第一段。\n\n第二段。'
  const bodyAdapter = new CodeMirrorAdapter(host, props(yamlLikeBody), () => {})
  bodyAdapter.run({ action: 'jump', line: 2, request: 1 })
  check(bodyAdapter.selectSourceLines()?.offset === 2 && bodyAdapter.selectSourceLines()?.text === 'name: body-name', 'YAML-like text did not use body line coordinates')
  bodyAdapter.view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'body-name' })) })
  check(findNext(bodyAdapter.view), 'Find did not include YAML-like body text')
  bodyAdapter.view.dispatch({ changes: { from: 0, insert: '正文' } })
  check(bodyAdapter.view.state.sliceDoc() === '正文' + yamlLikeBody, 'YAML-like body text cannot be edited at the first position')
  check(undo(bodyAdapter.view) && bodyAdapter.view.state.sliceDoc() === yamlLikeBody, 'Undo did not restore the body')
  bodyAdapter.destroy(); changes = []
  const blocks = '正文\r\n\r\n---\r\n\r\n> 第一行引用\n> 第二行引用\n引用续行\n\n\\---\r\n\\> 字面标记\r\n\r\n    > 代码\r\n\r\n标题\r\n---'
  const blockProps = { ...props(blocks), preferences: { ...DEFAULT_WRITING_PREFERENCES, showLineNumbers: true } }
  const blockAdapter = new CodeMirrorAdapter(host, blockProps, () => {})
  try {
    await tick()
    const { view } = blockAdapter
    check(view.state.doc.lines === 15, 'Mixed CRLF and LF collapsed logical source lines')
    const gutters = Array.from(host.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')).filter(element => !element.style.visibility)
    check(gutters.map(element => element.textContent).join(',') === Array.from({ length: 15 }, (_, index) => index + 1).join(','), 'Mixed CRLF and LF changed visible source line numbers')
    const lines = Array.from(host.querySelectorAll<HTMLElement>('.cm-content > .cm-line'))
    const divider = lines[2].querySelector('hr')
    const dividerWidth = divider?.getBoundingClientRect().width ?? 0
    check(divider && dividerWidth > 0 && Math.abs(dividerWidth - lines[2].clientWidth) < 1 && getComputedStyle(divider).borderTopStyle === 'solid', 'Inactive Markdown divider did not span its source line')
    check(lines.slice(4, 7).every(line => line.classList.contains('cm-quote-preview') && getComputedStyle(line).borderLeftStyle === 'solid' && !line.textContent?.includes('>')), 'Inactive block quote did not hide its markers and style every source line')
    check(host.querySelectorAll('hr').length === 1 && host.querySelectorAll('.cm-quote-preview').length === 3, 'Escaped markers, code or a Setext underline were rendered as Markdown blocks')
    blockAdapter.view.dispatch({ selection: { anchor: blockAdapter.view.state.doc.line(3).from } })
    check(!lines[2].querySelector('hr') && lines[2].textContent === '---', 'Active divider did not reveal its source')
    blockAdapter.view.dispatch({ selection: { anchor: blockAdapter.view.state.doc.line(5).from } })
    check(lines[2].querySelector('hr') && lines[4].textContent?.startsWith('> ') && !lines[5].textContent?.includes('>'), 'Moving the caret did not reveal only the active quote marker and restore the divider')
    check(editorSource(view.state) === blocks && changes.length === 0, 'Markdown preview changed the original source')
    view.dispatch({ selection: { anchor: view.state.doc.line(5).from, head: view.state.doc.line(6).to } })
    const reference = blockAdapter.selectSourceLines()
    check(reference?.text === '> 第一行引用\n> 第二行引用' && blocks.slice(reference.startOffset, reference.endOffset) === reference.text, 'Mixed line endings changed reference text or source offsets')
    blockAdapter.setReference(reference)
    const newline = view.state.doc.line(7).to
    const edited = blocks.replace('引用续行\n\n', '引用续行\n')
    view.dispatch({ changes: { from: newline, to: newline + 1 } })
    check(changes.at(-1) === edited, 'Deleting a line rewrote unrelated separators')
    blockAdapter.update({ ...blockProps, content: edited })
    check(undo(view) && changes.at(-1) === blocks, 'Undo did not restore the deleted LF in a CRLF document')
    check(redo(view) && changes.at(-1) === edited, 'Redo did not preserve mixed line endings')
    const external = '外部新行\r\n' + blocks
    blockAdapter.update({ ...blockProps, content: external })
    const refreshed = blockAdapter.selectSourceLines()
    check(editorSource(view.state) === external && view.state.doc.lines === 16 && refreshed?.offset === 6, 'External refresh did not preserve mixed lines and map the source selection')
  } finally {
    blockAdapter.destroy(); changes = []; contexts = []
  }
  const tableSource = '# 标题\r\n\r\n| 一 | 二 |\r\n| --- | --- |\r\n| 原文 | **强调** |\r\n'
  let adapter = new CodeMirrorAdapter(host, props(tableSource, true), () => {})
  await tick()
  check(host.querySelectorAll('[contenteditable=true]').length === 0, 'Read-only table exposes editable cells')
  adapter.view.dispatch({ changes: { from: 0, insert: '非法输入' } })
  const lockedCell = host.querySelector('td')!
  lockedCell.textContent = '非法修改'; lockedCell.dispatchEvent(new FocusEvent('blur'))
  check(editorSource(adapter.view.state) === tableSource && changes.length === 0, 'Read-only keyboard or table edits changed source')
  adapter.update(props(tableSource))
  await tick()
  check(host.querySelector('td')?.getAttribute('contenteditable') === 'true', 'Unlock did not update table editability')
  const prefix = '新增的前文。\r\n\r\n'
  adapter.view.dispatch({ changes: { from: 0, insert: prefix } }); await tick()
  const cell = host.querySelector('td')!
  cell.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  check(composing, 'Table editing did not pause external updates and saves')
  check(adapter.selectSourceLines()?.text === '| 原文 | **强调** |', 'A table cell did not locate its exact source row for the assistant')
  cell.textContent = '修改'; cell.dispatchEvent(new FocusEvent('blur')); await tick()
  check(editorSource(adapter.view.state) === prefix + tableSource.replace('原文', '修改'), 'Table edit changed surrounding text or CRLF line endings')
  check(!composing, 'Table blur did not release the pending input transaction')
  adapter.destroy(); changes = []

  const interactionSource = '# 开头\n\n- [ ] 检查任务\n\n```js\nconst value = "中文"\n```\n\n正文 **强调**。'
  adapter = new CodeMirrorAdapter(host, props(interactionSource), () => {})
  await tick()
  const task = host.querySelector<HTMLInputElement>('input[aria-label="任务完成状态"]')
  check(task && !task.disabled && host.querySelector('.cm-codeblock-widget'), 'Task or code preview did not render')
  task!.checked = true; task!.dispatchEvent(new Event('change'))
  check(adapter.view.state.sliceDoc() === interactionSource.replace('[ ]', '[x]'), 'Task checkbox changed unrelated source')
  adapter.view.dispatch({ selection: { anchor: adapter.view.state.doc.line(9).from + 1 } }); await tick()
  check(host.querySelectorAll('.cm-formatting-inline-visible').length >= 2, 'An active paragraph did not reveal all inline markers')
  adapter.update(props(interactionSource, true)); await tick()
  check(host.querySelector<HTMLInputElement>('input[aria-label="任务完成状态"]')?.disabled, 'Read-only task remains interactive')
  adapter.destroy(); changes = []

  const selectionSource = '重复 **句子** 😀\r\n\r\n重复 **句子** 😀\r\n最后一行'
  adapter = new CodeMirrorAdapter(host, props(selectionSource), () => {})
  const third = adapter.view.state.doc.line(3), fourth = adapter.view.state.doc.line(4)
  adapter.view.dispatch({ selection: { anchor: third.from + 4, head: fourth.from } })
  let range = adapter.selectSourceLines()!
  check(range.offset === 3 && range.limit === 1 && range.text === '重复 **句子** 😀', 'Selection ending at the next line start included an extra line')
  check(selectionSource.slice(range.startOffset, range.endOffset) === range.text, 'CRLF source offsets did not match the exact line snapshot')
  adapter.view.dispatch({ selection: { anchor: third.to, head: 2 } })
  range = adapter.selectSourceLines()!
  check(range.offset === 1 && range.limit === 3 && range.text === selectionSource.slice(0, selectionSource.indexOf('\r\n最后')), 'Reverse multiline reference omitted blank lines or Markdown marks')
  const position = adapter.savePosition()
  adapter.view.dispatch({ selection: { anchor: 0 } }); adapter.restorePosition(position)
  check(adapter.view.state.selection.main.empty && adapter.view.state.selection.main.head === 2, 'Source position restoration lost the caret column or restored a selection')
  adapter.view.dispatch({ selection: { anchor: third.from + 2 } })
  range = adapter.selectSourceLines()!
  check(range.offset === 3 && range.text === '重复 **句子** 😀', 'Caret reference did not choose the correct repeated line')
  adapter.setReference(range)
  adapter.view.dispatch({ changes: { from: third.from, insert: '变化' } })
  check((contexts.at(-1) as SelectedTextContext)?.text === '变化' + range.text, 'Changed source did not update the assistant reference')
  const current = editorSource(adapter.view.state)
  check(undo(adapter.view) && editorSource(adapter.view.state) === selectionSource, 'Undo lost the original source')
  check(redo(adapter.view) && editorSource(adapter.view.state) === current, 'Redo lost the edited source')
  adapter.update(props('外部完整版本'))
  check(!undo(adapter.view) && adapter.view.state.sliceDoc() === '外部完整版本', 'Undo crossed the external-version history boundary')
  check(sourceLineRange('单行', 2, 2) === null, 'An unterminated final line created a phantom source line')
  adapter.run({ action: 'find', request: 1 }); await tick()
  check(host.querySelector('[name=search]') && host.querySelector<HTMLElement>('.aw-editor-replace-row')?.hidden, 'Find must open with replacement collapsed')
  adapter.run({ action: 'jump', line: 1, request: 2 })
  check(adapter.view.state.selection.main.head === 0, 'Source line jump did not position the caret')
  adapter.view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  check(composing, 'Composition start did not pause document input')
  adapter.view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); await tick()
  check(!composing, 'Composition completion did not resume document input')
  adapter.destroy()
  check(!host.querySelector('.cm-editor'), 'Destroy leaked an editor instance')
  // Check the real preview cascade, including the library's fixed light defaults.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const paint = canvas.getContext('2d')!
  const rgb = (color: string) => {
    paint.clearRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1)
    return Array.from(paint.getImageData(0, 0, 1, 1).data)
  }
  const luminance = (channels: number[]) => channels.slice(0, 3).map(value => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
  const styledSource = '# 资料\n\n读取 `/skill/media-design/references/video-direction.md`。\n\n| 当前任务 | 资料 |\n| --- | --- |\n| 配乐立场 | 戏剧配乐 |\n'
  adapter = new CodeMirrorAdapter(host, props(styledSource, true), () => {})
  await tick()
  for (const { id, colors } of appThemes) {
    const background = colors.background, foreground = colors.foreground
    host.style.setProperty('--aw-bg', background)
    host.style.setProperty('--aw-fg', foreground)
    for (const image of [false, true]) {
      host.classList.toggle('has-bg', image)
      host.style.background = image ? 'linear-gradient(135deg, #fff, #111)' : background
      for (const selector of ['.cm-code', '.cm-table-editor th']) {
        const element = host.querySelector(selector)
        check(element, `${id}: missing ${selector} preview`)
        const style = getComputedStyle(element!)
        const ink = rgb(style.color), surface = rgb(style.backgroundColor), base = rgb(background)
        const contrast = (Math.max(luminance(ink), luminance(surface)) + 0.05) / (Math.min(luminance(ink), luminance(surface)) + 0.05)
        check(surface[3] === 255 && contrast >= 4.5, `${id}: ${selector} text contrast is ${contrast.toFixed(2)} (image=${image})`)
        check(surface.slice(0, 3).every((value, index) => Math.abs(value - base[index]) <= 28), `${id}: ${selector} surface is too far from the document theme`)
      }
    }
  }
  adapter.destroy()
  host.classList.remove('has-bg')
  host.removeAttribute('style')
  // Keep a representative preview for screenshot verification.
  const preview = props('# 雨夜来信\n\n他把信放在桌上。**没有署名。**\n\n读取 `/skill/media-design/references/video-direction.md`。\n\n---\n\n> “你终于回来了。”\n> “信还在桌上。”\n\n' + tableSource.slice(tableSource.indexOf('|')))
  previewAdapter = new CodeMirrorAdapter(host, preview, () => {})
  await tick()
  check(!document.querySelector('img[src], iframe'), 'Editor introduced remote media loading')
  check(EditorState.create({ doc: '原文' }).doc.toString() === '原文', 'Unexpected CodeMirror state')
  return 'Verified mixed-line-ending divider and quote previews, gutter and source offsets, exact source roundtrips and undo, YAML repair, NBSP, read-only and shifted CRLF table editing, whole-line references, source positions, history boundaries, search, jump, composition events, teardown and preview contrast in all themes with and without image backgrounds.'
}

let searchAdapter: CodeMirrorAdapter | null = null
export async function verifyEditorSearchPanel() {
  previewAdapter?.destroy(); previewAdapter = null
  const host = document.getElementById('root')!
  host.className = 'markdown-editor'
  const mount = document.createElement('div')
  mount.className = 'markdown-editor-host'
  host.append(mount)
  const content = '---\nname: title\n---\nalpha Alpha alphabet\nalpha'
  const props: MarkdownEditorProps = { content, rootPath: null, preferences: DEFAULT_WRITING_PREFERENCES, onChange: () => {} }
  searchAdapter = new CodeMirrorAdapter(mount, props, () => {})
  const view = searchAdapter.view
  const key = (target: HTMLElement, value: string, options: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...options }))
  const input = (name: string, value: string) => {
    const field = host.querySelector<HTMLInputElement>(`input[name=${name}]`)!
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    return field
  }
  view.focus()
  const before = view.scrollDOM.getBoundingClientRect().top
  key(view.contentDOM, 'f', { ctrlKey: true })
  await tick()
  const panel = host.querySelector<HTMLElement>('.aw-editor-search')!
  const field = host.querySelector<HTMLInputElement>('input[name=search]')!
  const replaceRow = host.querySelector<HTMLElement>('.aw-editor-replace-row')!
  check(panel && replaceRow.hidden && document.activeElement === field, 'Ctrl+F must focus a compact, search-only panel')
  check(view.scrollDOM.getBoundingClientRect().top === before, 'Opening search displaced the document')
  input('search', 'alpha')
  key(field, 'Enter')
  const first = view.state.selection.main.from
  check(first === content.indexOf('alpha Alpha'), 'Search selected YAML-like body text')
  key(field, 'Enter', { isComposing: true })
  check(view.state.selection.main.from === first, 'IME confirmation navigated to another match')
  key(field, 'Enter')
  check(view.state.selection.main.from > first, 'Enter did not find the next match')
  key(field, 'Enter', { shiftKey: true })
  check(view.state.selection.main.from === first, 'Shift+Enter did not find the previous match')
  host.querySelector<HTMLButtonElement>('[aria-label="区分大小写"]')!.click()
  host.querySelector<HTMLButtonElement>('[aria-label="全词匹配"]')!.click()
  key(field, 'Enter')
  check(view.state.selection.main.from === content.lastIndexOf('alpha'), 'Search option buttons did not affect matching')
  host.querySelector<HTMLButtonElement>('[aria-label="正则表达式"]')!.click()
  input('search', '[')
  check(field.getAttribute('aria-invalid') === 'true', 'Invalid regexp was not marked')
  key(field, 'Enter')
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'alpha', replace: 'beta' })) })
  check(field.value === 'alpha' && field.getAttribute('aria-invalid') === 'false', 'External query changes were not synchronized')
  key(field, 'h', { ctrlKey: true })
  const replacement = host.querySelector<HTMLInputElement>('input[name=replace]')!
  check(!replaceRow.hidden && document.activeElement === replacement, 'Ctrl+H must expand and focus replacement')
  replacement.value = 'beta'; replacement.dispatchEvent(new Event('input', { bubbles: true }))
  host.querySelector<HTMLButtonElement>('[aria-label="全部替换"]')!.click()
  check(view.state.sliceDoc() === '---\nname: title\n---\nbeta beta betabet\nbeta', 'Replacement changed metadata or failed to update body matches')
  check(undo(view) && view.state.sliceDoc() === content, 'Replacement did not preserve native undo')
  searchAdapter.update({ ...props, readOnly: true })
  check(replaceRow.hidden && host.querySelector<HTMLButtonElement>('[name=toggle-replace]')!.hidden, 'Read-only search exposes replacement controls')
  searchAdapter.run({ action: 'replace', request: 1 })
  check(replaceRow.hidden, 'Replace command bypassed read-only presentation')
  searchAdapter.update(props)
  searchAdapter.run({ action: 'replace', request: 2 })
  check(!replaceRow.hidden && document.activeElement === replacement, 'Replace command did not expand replacement')
  host.querySelector<HTMLButtonElement>('[name=toggle-replace]')!.click()
  check(replaceRow.hidden && document.activeElement === field, 'Collapsing replacement lost input focus')
  key(field, 'Escape')
  check(!host.querySelector('.aw-editor-search') && view.hasFocus, 'Escape did not close search and return editor focus')
  searchAdapter.run({ action: 'find', request: 3 })
  for (const { id: theme } of appThemes) for (const width of [320, 1000]) {
    setPreviewTheme(theme)
    Object.assign(host.style, { width: `${width}px`, fontSize: '30px', lineHeight: '48px', fontFamily: 'serif', backgroundImage: 'linear-gradient(110deg, #986a55, #303853)' })
    await tick()
    const current = host.querySelector<HTMLElement>('.aw-editor-search')!
    const bounds = current.getBoundingClientRect(), outer = host.getBoundingClientRect()
    check(bounds.width <= 420 && bounds.height <= 46 && bounds.left >= outer.left && bounds.right <= outer.right, 'Search is not compact or overflows in theme ' + theme)
    check(Math.abs(outer.right - bounds.right - 12) <= 1, 'Search is not anchored to the editor right edge')
    check(getComputedStyle(current).fontSize === '13px', 'Search inherited manuscript typography')
    for (const element of current.querySelectorAll<HTMLElement>('input, button')) {
      if (!element.getBoundingClientRect().width) continue
      const rect = element.getBoundingClientRect()
      check(rect.left >= bounds.left && rect.right <= bounds.right, 'Search controls overflow at width ' + width)
    }
    searchAdapter.run({ action: 'replace', request: 4 })
    check(current.getBoundingClientRect().height <= 80, 'Expanded replacement is oversized')
    host.querySelector<HTMLButtonElement>('[name=toggle-replace]')!.click()
  }
  searchAdapter.update({ ...props, content: '# 雨夜来信\n\n雨声落在窗沿。他把信放在桌上，轻轻推到她面前。\n\n“没有署名？”她问。\n\n他摇了摇头。远处传来末班电车的铃声，雨夜又恢复了安静。' })
  searchAdapter.run({ action: 'find', request: 5 })
  input('search', '雨')
  Object.assign(host.style, { width: '100%', backgroundImage: 'none', fontSize: '19px', lineHeight: '32px' })
  setPreviewTheme('velvet-plum')
  return 'Verified compact search in every theme at 320/1000px, independent typography, Ctrl+F/H, Enter/Shift+Enter/Escape, IME, query options, invalid regex, body replace/undo, read-only and external query updates.'
}

export function finishEditorSearchPanel() { searchAdapter?.destroy(); searchAdapter = null }
