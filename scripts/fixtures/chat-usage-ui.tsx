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
import type { ChatMessage } from '../../src/shared/app-contracts'
import '../../src/renderer/src/styles/index.css'
import '../../src/renderer/src/workbench.css'

let tokens: number | null = 40960
let sessionSequence = 0
let messages: ChatMessage[] = []
let chatGPT = false
const project = 'fixture-project'
window.electronAPI = {
  getProjectUIState: async () => ({}),
  patchProjectUIState: async (_root, patch) => patch,
  getDirectoryTree: async () => [],
  plotSketchList: async () => ({ projectRef: project, resourceId: 'plot-library', revision: 1, sketches: [], chains: [] }),
  getModelCatalog: async () => [{ id: 'fixture', name: 'DeepSeek', isCustom: true, configured: !chatGPT, models: [
    { id: 'chat', name: 'DeepSeek Chat', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 128000, thinkingLevels: [], isCustom: true },
    { id: 'small', name: '小窗口模型', api: 'openai-completions', baseUrl: 'http://fixture.invalid', contextWindow: 64000, thinkingLevels: [], isCustom: true },
  ] }, { id: 'chatgpt', name: 'ChatGPT 套餐', isCustom: false, configured: chatGPT, models: [
    { id: 'plan-model', name: 'ChatGPT 套餐模型', api: 'openai-responses', baseUrl: 'https://api.openai.com/v1', contextWindow: 128000, thinkingLevels: ['off', 'low'], isCustom: false },
  ] }],
  chatLoadSession: async (_root, id) => ({ ...createEmptySession(), id, messages, title: '雨夜章节讨论', contextTokens: tokens, usage: {
    usage: { ...emptyUsage(), input: 146400, output: 40000, totalTokens: 186400 },
    stages: [{ stage: 'conversation:root', usage: { ...emptyUsage(), input: 146400, output: 40000, totalTokens: 186400 } }],
  }, contextBreakdown: tokens === null ? undefined : { systemPrompt: 1200, toolDescriptions: 2400, skillDescriptions: 360 } }),
  onAiChatStreamChunk: () => () => {},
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
      panels={[{ id: 'chat', label: 'AI 助手', icon: <MessageSquare size={16} />, content: <ChatDialog rootPath={project} appSettings={{ themeId: theme, defaultProvider: plan ? 'chatgpt' : 'fixture', defaultModel: plan ? 'plan-model' : 'chat', selectedModels: { fixture: ['chat', 'small'], chatgpt: ['plan-model'] } }} onSettingsPatch={() => {}} selectedTextContext={null} variant={sidebar ? 'sidebar' : 'full'} sessionCommand={command} onActiveSessionChange={noop} /> }]} />
  </div></ModelCatalogProvider>
}
const root = createRoot(document.getElementById('root')!)
flushSync(() => root.render(<Harness />))
Object.assign(window, {
  usageChatGPT: () => { chatGPT = true; flushSync(() => setChatGPT(true)); window.dispatchEvent(new Event('qings:models-changed')) },
  usageLayout: (sidebar: boolean) => flushSync(() => setLayout(sidebar)),
  usageTheme: (theme: string) => flushSync(() => setTheme(theme)),
  usageLoad: (value: number | null) => { tokens = value; flushSync(() => loadSession(`fixture-session-${++sessionSequence}`)) },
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
