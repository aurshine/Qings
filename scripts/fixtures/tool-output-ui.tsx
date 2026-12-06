import React from 'react'
import { createRoot } from 'react-dom/client'
import { ToolMessage } from '../../src/renderer/src/features/chat/ToolMessage'
import { compactToolDetails } from '../../src/shared/tool-display'
import type { SubagentStep } from '../../src/shared/app-contracts'
import '../../src/renderer/src/styles/index.css'
import '../../src/renderer/src/features/chat/chat-workspace.css'

const readExcerpt = '雨落在窗上。\r\n'.repeat(19) + '窗外的风。'.repeat(1660) + '末尾的信'
const subagentSteps: SubagentStep[] = [
  { role: 'assistant', id: 'note', content: '我先核对第二章。' },
  { role: 'tool', id: 'child', toolCallId: 'child', toolName: 'read', timestamp: 0, status: 'success',
    input: { requests: [{ path: '/fiction/非常长的标题需要在文稿伴随栏里换行显示的第二章.md' }] },
    displayDetails: JSON.stringify(compactToolDetails('read', { items: [
      { path: '/fiction/非常长的标题需要在文稿伴随栏里换行显示的第二章.md', kind: 'file',
        pagination: { offset: 4, limit: 1, total: 4 }, text: '子任务读到的原文。' },
    ] })) },
]
const cases = [
  { name: 'read', title: '读取多个资源', input: { requests: [
    { path: '/fiction/第一章.md' }, { path: '/fiction' }, { path: '/fiction/不存在.md' },
  ] }, data: { summary: '资源读取结束：2 项成功，1 项失败', items: [
    { kind: 'file', path: '/fiction/第一章.md', pagination: { offset: 12, limit: 20, total: 500, reached_end: false }, text: readExcerpt },
    { kind: 'directory', path: '/fiction', pagination: null, text: '---\nchildren:\n  - name: 第一章.md\n    kind: file\n---\n' },
    { error: '资源访问失败：ENOENT' },
  ] } },
  { name: 'read', title: '列出目录', data: { summary: '资源读取结束：1 项成功，0 项失败', items: [{ kind: 'directory', path: '/memory', pagination: null, text: '---\nchildren:\n  - name: 资料甲.md\n    kind: file\n---\n' }] } },
  { name: 'search', title: '搜索正文与草图', data: { summary: '已搜索授权资源', path: '/', query: '雨夜', hits: [{ path: '/fiction/第一章.md', line: 12, text: '雨夜，他听见门外的脚步声。'.repeat(30), match: { start: 0, length: 2 } }, { path: '/fiction/第一章.md', line: 19, text: '另一处命中' }, { path: '/fiction/第二章.md', line: 8, text: '第二章的命中' }], errors: [{ path: '/backstage', message: '草图分区暂时无法读取' }], pagination: { offset: 1, limit: 3, total: 8, reached_end: false } } },
  { name: 'edit', title: '修改失败', error: true, input: { path: '/fiction/待修改章节.md', old_text: '这段是编辑尝试' }, data: { summary: '工具调用失败', code: 'MATCH_NOT_FOUND', error: '修改失败：old_text 未在当前文件中找到。请重新读取目标片段后修改。\n目标：/fiction/待修改章节.md' } },
  { name: 'move', title: '移动正文', data: { summary: '已移动资源：/fiction/第一卷/第一章.md', path: '/fiction/第一章.md', completed_changes: [{ path: '/fiction/第一卷/第一章.md', previousPath: '/fiction/第一章.md', kind: 'structure' }] } },
  { name: 'subagent', title: '连续性核查', input: { agent: 'continuity-reviewer', task: '核对伤口位置' },
    subagentModel: { provider: 'aux-fixture', model: 'story-continuity-review' },
    data: { agent: 'continuity-reviewer', report: '第二章与第四章对伤口位置的描述不一致，建议核对原文。\n'.repeat(80) + '**报告结尾**' } },
  { name: 'read', title: '读取长清单', data: { items: Array.from({ length: 25 }, (_, i) => ({ kind: 'file', path: `/fiction/卷${i + 1}/同名章节.md`, pagination: { offset: 1, limit: 2000, total: 1, reached_end: true }, text: '章节正文' })) } },
  { name: 'search', title: '无搜索结果', data: { path: '/fiction', query: '不存在', hits: [], errors: [], pagination: { offset: 1, total: 0, reached_end: true } } },
  { name: 'edit', title: '替换正文', input: { old_text: '原来的句子', new_text: '替换后的句子' }, data: { path: '/fiction/测试章节.md', changed: true } },
  { name: 'write', title: '追加设定', input: { mode: 'append', content: '雾角延迟三秒。' }, data: { path: '/backstage/雾港设定.md', changed: true } },
  { name: 'write', title: '空追加', input: { mode: 'append', content: '不应显示为写入结果' }, data: { path: '/backstage/雾港设定.md', changed: false } },
  { name: 'read', title: '正在读取', running: true, input: { requests: [{ path: '/fiction/下一章.md' }] } },
]

createRoot(document.getElementById('root')!).render(<main style={{ padding: 24, maxWidth: 1150, margin: 'auto', fontFamily: 'system-ui', color: 'var(--aw-text)' }}>
  <h1 style={{ fontSize: 20, marginBottom: 18 }}>工具执行结果</h1>
  <div style={{ display: 'grid', gap: 16 }}>
    {cases.map((item, index) => <section key={index} data-case={index}><ToolMessage
      message={{ id: String(index), role: 'tool', toolCallId: String(index), toolName: item.name, toolDisplayName: item.title, timestamp: Date.now(), status: item.running ? 'running' : item.error ? 'error' : 'success', input: item.input ?? {},
        subagentModel: item.subagentModel,
        subagentSteps: item.name === 'subagent' ? subagentSteps : undefined,
        displayDetails: JSON.stringify(item.name === 'subagent' ? item.data : compactToolDetails(item.name, item.data)) }}
      loadReadPage={index === 0 ? async (row, offset) => row === 0 ? { text: readExcerpt.slice(offset), nextOffset: null } : null : undefined} /></section>)}
  </div>
</main>)

Object.assign(window, { setToolTheme: (dark: boolean) => {
  const colors = dark ? { bg: '#16181d', text: '#e6e7eb', muted: '#a4a8b3', panel: '#20232b', border: '#393d49' } : { bg: '#fafafa', text: '#22252b', muted: '#68707d', panel: '#fff', border: '#d9dde5' }
  document.body.style.background = colors.bg
  for (const [name, value] of Object.entries({ '--aw-text': colors.text, '--aw-text-muted': colors.muted, '--aw-panel-bg': colors.panel, '--aw-border': colors.border })) document.documentElement.style.setProperty(name, value)
} })
;(window as unknown as { setToolTheme: (dark: boolean) => void }).setToolTheme(false)
