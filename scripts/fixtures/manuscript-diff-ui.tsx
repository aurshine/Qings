import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as monaco from 'monaco-editor/editor/editor.api'
import { TurnChanges } from '../../src/renderer/src/features/chat/TurnChanges'
import { useAppTheme } from '../../src/renderer/src/hooks/useAppTheme'
import '../../src/renderer/src/styles/index.css'
import type { ElectronAPI } from '../../src/shared/electron-api'

import { ComparisonContext } from '../../src/renderer/src/workbench/comparison'
import { MarkdownEditor } from '../../src/renderer/src/components/markdown-editor/MarkdownEditor'
import { DEFAULT_WRITING_PREFERENCES } from '../../src/shared/manuscript'
import type { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'

const original = Array.from({ length: 2000 }, (_, i) => `第${i + 1}段：雨在黄昏落下，旅人推开旧书店的门。`).join('\n')
const after = original.replace('第2段：', '第2段：一封意外的来信。')
const chapter = '/fiction/第一章.md'
const draft = '她把信揉成一团，塞进抽屉深处。\r\n中间一段保留\r\n手写结尾'
const directory = '/backstage/主题企划'
const directorySnapshot = `${directory}/.directory.md`
const data: Record<string, { before: string | null; after: string | null }> = { [chapter]: { before: original, after }, '/fiction/新建.md': { before: null, after: '新的故事。'.repeat(200) }, '/fiction/删除.md': { before: '被删除的段落。\n第二行。', after: null },
  '/backstage/第一链/草图.md': { before: '---\ntype: 剧情\n---\n原文', after: '---\ntype: 剧情\n---\n新正文' },
  '/skill/review/SKILL.md': { before: '---\nname: review\ndescription: Review scenes\n---\nRead the scene.', after: '---\nname: review\ndescription: Review scenes\n---\nRead the revised scene.' },
  '/skill/review/references/notes.md': { before: null, after: '# Reference\nA newly captured resource.' },
  '/memory/memory.md': { before: '保持原风格。', after: '保持原风格。\n新增人物约定。' },
  [directorySnapshot]: { before: '---\nchildren: []\n---\n', after: '---\nchildren:\n  - name: 新建.md\n    kind: file\n---\n' } }
let reads = 0
let summaryReads = 0
let finished = false
let cleared = false
let failRevert = false
const reverted = new Set<string>()
const revertRequests: Array<string | undefined> = []
let end: Parameters<ElectronAPI['onAiChatStreamEnd']>[0]
let resource: Parameters<ElectronAPI['onAiResourceChanged']>[0]
const getSummary: ElectronAPI['getTurnChangeSummary'] = async id => finished && !cleared ? {
    id, status: 'stopped',
    files: Object.entries(data).filter(([path]) => id !== 'first' || path === chapter || path === '/memory/memory.md').map(([path, file]) => ({
      path,
      displayPath: path === directorySnapshot ? directory : path,
      kind: file.before === null ? 'created' : file.after === null ? 'deleted' : 'modified',
      ...(reverted.has(path) ? { reverted: true } : {}),
    })),
  } : null
window.electronAPI = {
  getTurnChangeSummary: (id, root) => { summaryReads++; return getSummary(id, root) },
  readTurnChangeFile: async (id, path, _root, projection) => {
    reads++
    if (projection === 'content') return {
      path,
      before: id === 'first' ? '她把信折好，放回抽屉。\n中间一段保留\n旧结尾' : draft.replace('深处', ''),
      after: draft.replace('深处', id === 'first' ? '' : '最深处'),
    }
    if (id === 'first' && path === chapter) return { path, before: '第一版', after: original }
    if (id === 'first' && path === '/memory/memory.md') return { path, before: '原始约定', after: '此前的约定' }
    return { path, ...data[path] }
  },
  revertTurnChanges: async (id, root, path) => {
    revertRequests.push(path)
    if (failRevert) return { error: '资源在本轮之后已变化' }
    for (const key of path ? [path] : Object.keys(data)) reverted.add(key)
    return { summary: await getSummary(id, root) }
  },
  onAiChatStreamEnd: listener => { end = listener; return () => {} },
  onAiResourceChanged: listener => { resource = listener; return () => {} },
} as Pick<ElectronAPI, 'getTurnChangeSummary' | 'readTurnChangeFile' | 'revertTurnChanges' | 'onAiChatStreamEnd' | 'onAiResourceChanged'> as ElectronAPI
;(window as any).diffTest = {
  models: () => monaco.editor.getModels().map(model => model.getValue()),
  panes: () => {
    const pair = monaco.editor.getDiffEditors()[0]?.getModel()
    return pair && [pair.original.getValue(), pair.modified.getValue()]
  },
  reads: () => reads,
  summaryReads: () => summaryReads,
  requests: () => revertRequests,
  failRevert: (fail: boolean) => { failRevert = fail },
  finish: () => { finished = true; end({ requestId: 'turn', status: 'stopped' }) },
  clear: () => { cleared = true; resource({ projectRef: 'book', resourceId: 'turn-change-history', scope: 'workspace', kind: 'deleted', revision: 1 }) },
}
function Fixture() {
  const [theme, setTheme] = useState('ia-light')
  ;(window as any).setDiffTheme = setTheme
  useAppTheme(theme)
  const [content, setContent] = useState(draft)
  const [fullPage, setFullPage] = useState(false)
  const [conflict, setConflict] = useState(false)
  const current = React.useRef<EditorView | null>(null)
  Object.assign((window as any).diffTest, {
    typeInDiff: () => {
      const pane = monaco.editor.getDiffEditors()[0].getModifiedEditor()
      pane.setPosition({ lineNumber: 3, column: 5 })
      pane.trigger('keyboard', 'type', { text: '。' })
    },
    replaceFirst: () => current.current!.dispatch({ changes: { from: 3, to: 7, insert: '收起' } }),
    undo: () => undo(current.current!), content: () => content,
    setFullPage, setConflict,
    undoDiff: () => monaco.editor.getDiffEditors()[0].getModifiedEditor().trigger('keyboard', 'undo', null),
  })
  return <>
    <ComparisonContext.Provider value={{
      open: async path => path === chapter,
      draft: path => path === chapter ? { view: fullPage ? undefined : current, content, busy: false, conflict, status: conflict ? '内容冲突' : '已保存',
        change: setContent, setComposing: () => {}, flush: async () => true } : undefined,
    }}>
      <TurnChanges rootPath="book" requestId="turn" themeId={theme}
        turns={[{ id: 'first', number: 1 }, { id: 'turn', number: 3 }]} />
    </ComparisonContext.Provider>
    {!fullPage && <div className="writing-body" style={{ height: 500 }}>
      <div className="writing-page">
        <MarkdownEditor viewRef={current} rootPath={null} filePath={null} preferences={DEFAULT_WRITING_PREFERENCES}
          content={content} onChange={setContent} />
      </div>
    </div>}
  </>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
