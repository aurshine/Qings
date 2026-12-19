import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { MessageSquare } from 'lucide-react'
import { ChatDialog } from '../../src/renderer/src/features/chat/ChatDialog'
import { ModelCatalogProvider } from '../../src/renderer/src/modelProviders'
import { WorkbenchCompanion } from '../../src/renderer/src/components/WorkbenchCompanion'
import { useAppTheme } from '../../src/renderer/src/hooks/useAppTheme'
import { emptyUsage } from '../../src/shared/token-usage'
import { createEmptySession, type ChatSessionCommand } from '../../src/renderer/src/features/chat/chat-state'
import type { ElectronAPI } from '../../src/shared/electron-api'
import type { AiChatStreamEventData, ChatStreamChunk } from '../../src/shared/ai-contracts'
import type { ChatMessage } from '../../src/shared/app-contracts'
import { compactToolDetails } from '../../src/shared/tool-display'
import '../../src/renderer/src/styles/index.css'
import '../../src/renderer/src/workbench.css'

let tokens: number | null = 40960
let countedModel: string | undefined
let sessionSequence = 0
let messages: ChatMessage[] = []
let chatGPT = false
let activeRequest: string | undefined
const streamListeners = new Set<(data: AiChatStreamEventData) => void>()
const project = 'fixture-project'
const chapter = '/fiction/第一卷/第二章 · 灯塔来信.md'
const settings = '/backstage/雾港设定.md'
const chapterRun = 'chapter-run'
const timestamp = new Date(2026, 10, 30, 14, 20).getTime()
const recordedUsage = { ...emptyUsage(), input: 66000, cacheRead: 73200, cacheWrite: 7200, output: 40000, totalTokens: 186400 }
const demoMessages: ChatMessage[] = [
  { id: 'author', role: 'user', versions: { current: 2, branchIds: ['first', 'second'] }, timestamp, content: `先读第二章，查找前文中雾角的约定，再调整开篇。把延迟的秒数记进设定。\n<SelectedText path="${chapter}" offset="1" limit="1">\n潮水在凌晨四点退去。\n</SelectedText>` },
  { id: 'plan', role: 'assistant', timestamp, content: '我先核对约定，再把雾角的异常放在来信出现之后。' },
  ...([
    ['read', { requests: [{ path: chapter }] }, { items: [{ kind: 'file', path: chapter, text: '潮水在凌晨四点退去。\n林澈在灯塔台阶上拾起一封信。', pagination: { offset: 1, limit: 24, total: 24 } }] }],
    ['search', { path: '/fiction', query: '雾角' }, { path: '/fiction', query: '雾角', hits: [{ path: '/fiction/附录/航海守则.md', line: 12, text: '雾角每隔三十秒响一次。', match: { start: 0, length: 2 } }] }],
    ['edit', { path: chapter, old_text: '第二声雾角按时响起。', new_text: '第二声雾角迟了三秒。' }, { path: chapter, changed: true }],
    ['write', { path: settings, mode: 'append', content: '灯塔附近的第二声雾角延迟三秒。' }, { path: settings, changed: true }],
  ] as const).map(([toolName, input, result], i): ChatMessage => ({ id: `tool-${i}`, role: 'tool', toolName, toolCallId: `tool-${i}`, timestamp, status: 'success', input, displayDetails: JSON.stringify(compactToolDetails(toolName, result)) })),
  { id: 'reply', role: 'assistant', branchPointId: 'chapter-completed', timestamp, content: '已调整第二章开篇，并将雾角的设定补进幕后企划。**信件仍是开篇的第一个悬念。**' },
]
window.electronAPI = {
  getProjectUIState: async () => ({}),
  patchProjectUIState: async (_root, patch) => patch,
  getDirectoryTree: async () => [],
  listResourceDirectory: async () => [{ kind: 'directory', path: '/fiction', name: 'fiction' }],
  onAiResourceChanged: () => () => {},
  getModelCatalog: async () => [{ id: 'fixture', name: 'DeepSeek', isCustom: true, configured: !chatGPT, models: [
    { id: 'chat', name: 'DeepSeek Chat', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 128000, thinkingLevels: ['off'], isCustom: true },
    { id: 'small', name: 'lfm3', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 64000, thinkingLevels: ['off'], isCustom: true },
    { id: 'qwen4', name: 'Qwen4', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 262144, thinkingLevels: ['off', 'low', 'high', 'xhigh'], isCustom: true },
    { id: 'verre', name: 'Verre', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 65536, thinkingLevels: [], isCustom: true },
    { id: 'long', name: 'LongModelNameThatExceedsTheAvailableSpaceInTheCompanionComposer', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 64000, thinkingLevels: ['off'], isCustom: true },
  ] }, { id: 'chatgpt', name: 'ChatGPT 套餐', isCustom: false, configured: chatGPT, models: [
    { id: 'plan-model', name: 'ChatGPT 套餐模型', api: 'openai-responses', baseUrl: 'https://api.openai.com/v1', contextWindow: 128000, thinkingLevels: ['off', 'low'], isCustom: false },
  ] }],
  chatListSessions: async () => [
    { id: chapterRun, title: '调整灯塔来信开篇', createdAt: new Date(timestamp).toISOString(), updatedAt: new Date(timestamp).toISOString() },
    { id: 'previous', title: '雨夜章节讨论', createdAt: new Date(timestamp).toISOString(), updatedAt: new Date(timestamp).toISOString() },
  ],
  chatLoadSession: async (_root, id) => ({ ...createEmptySession(), id, messages: id === chapterRun ? demoMessages : messages, title: id === chapterRun ? '调整灯塔来信开篇' : '雨夜章节讨论', contextTokens: tokens, usage: {
    usage: recordedUsage,
    stages: [{ stage: 'conversation:root', usage: recordedUsage }],
  }, outputTokensPerSecond: id === chapterRun ? 12.5 : undefined,
  lastInputTokens: tokens === null ? undefined : 40000,
  contextModel: countedModel ? { provider: 'fixture', model: countedModel } : undefined,
  contextBreakdown: tokens === null ? undefined : { systemPrompt: 1560, toolDefinitions: 2400, source: tokens === 0 ? 'estimate' : 'api' } }),
  aiChat: async ({ requestId }: { requestId: string }) => { activeRequest = requestId; return { stream: true, requestId } },
  aiChatAbort: async () => { activeRequest = undefined },
  onAiChatStreamChunk: (callback: (data: AiChatStreamEventData) => void) => { streamListeners.add(callback); return () => { streamListeners.delete(callback) } },
  onAiChatStreamEnd: () => () => {},
} as unknown as ElectronAPI

let setLayout: (value: boolean) => void
let setTheme: (value: string) => void
let setChatGPT: (value: boolean) => void
let loadSession: (sessionId: string) => void
const noop = () => {}
function Harness() {
  const [sidebar, updateLayout] = useState(false)
  const [theme, updateTheme] = useState('ia-light')
  const [plan, updatePlan] = useState(false)
  const [command, updateCommand] = useState<ChatSessionCommand>()
  setChatGPT = updatePlan
  setLayout = updateLayout
  setTheme = updateTheme
  loadSession = sessionId => updateCommand({ kind: 'select', sessionId })
  useAppTheme(theme)
  return <ModelCatalogProvider root={project}><div style={{ height: 660, display: 'flex', justifyContent: sidebar ? 'flex-end' : undefined, background: 'var(--aw-bg)' }}>
    <WorkbenchCompanion visible fullPage={!sidebar} collapsed={false} value="chat" onChange={() => {}} onCollapse={() => {}}
      panels={[{ id: 'chat', label: 'AI 助手', icon: <MessageSquare size={16} />, content: <ChatDialog rootPath={project} appSettings={{ themeId: theme, defaultProvider: plan ? 'chatgpt' : 'fixture', defaultModel: plan ? 'plan-model' : 'chat', selectedModels: { fixture: ['chat', 'small', 'long', 'qwen4', 'verre'], chatgpt: ['plan-model'] } }} onSettingsPatch={() => {}} selectedTextContext={null} variant={sidebar ? 'sidebar' : 'full'} sessionCommand={command} onActiveSessionChange={noop} /> }]} />
  </div></ModelCatalogProvider>
}
const root = createRoot(document.getElementById('root')!)
flushSync(() => root.render(<Harness />))
Object.assign(window, {
  usageChatGPT: () => { chatGPT = true; flushSync(() => setChatGPT(true)); window.dispatchEvent(new Event('qings:models-changed')) },
  usageLayout: (sidebar: boolean) => flushSync(() => setLayout(sidebar)),
  usageTheme: (theme: string) => flushSync(() => setTheme(theme)),
  usageLoad: (value: number | null, model?: string) => { tokens = value; countedModel = model; flushSync(() => loadSession(`fixture-session-${++sessionSequence}`)) },
  loadChapterRun: () => flushSync(() => loadSession(chapterRun)),
  emitChatChunk: (chunk: ChatStreamChunk) => {
    if (!activeRequest) throw new Error('No active chat request')
    const requestId = activeRequest
    flushSync(() => streamListeners.forEach(callback => callback({ requestId, chunk })))
  },
  navigationLoad: (count: number) => {
    messages = Array.from({ length: count }, (_, index): ChatMessage[] => [
      { id: `question-${index}`, role: 'user', content: index === 1 ? '你改在哪个分支了，为什么我没看到改动' : index === 2 ? '' : `第 ${index + 1} 条问题 ${'讨论雨夜来信的开场与角色动机。'.repeat(8)}`, timestamp: index,
        images: index === 2 ? [{ id: 'image-1', assetId: 'image-1', name: '图片1', originalName: 'pixel.png', mimeType: 'image/png', size: 68, dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5nUAAAAASUVORK5CYII=' }] : [] },
      { id: `thinking-${index}`, role: 'thinking', content: '不应进入预览的思考', timestamp: index },
      { id: `reply-${index}`, role: 'assistant', content: index === 1 ? '改动都在本地 **master** 分支上，没有推到远端（这个仓库没有配置 remote）。当前 HEAD：\n```text db38f8ac test(editor): cover file tree context...\n' : `第 ${index + 1} 条回复\n${'雨从屋檐落下，信纸的折痕里藏着一个秘密。'.repeat(25)}`, timestamp: index },
      { id: `reply-end-${index}`, role: 'assistant', content: '[参考链接](https://example.org "隐藏的链接提示")', timestamp: index },
    ]).flat()
    if (count === 3) messages = messages.slice(0, -3)
    flushSync(() => loadSession(`fixture-session-${++sessionSequence}`))
  },
})
