import React from 'react'
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../src/renderer/src/constants'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ChatDialog } from '../../src/renderer/src/features/chat/ChatDialog'
import { ChatExplorer } from '../../src/renderer/src/features/chat/ChatExplorer'
import { ModelCatalogProvider } from '../../src/renderer/src/modelProviders'
import { createEmptySession, type ChatSessionCommand } from '../../src/renderer/src/features/chat/chat-state'
import type { ElectronAPI } from '../../src/shared/electron-api'
import type { AppSettingsState, ChatSession, ChatImageAttachment } from '../../src/renderer/src/global'
import type { AiChatParams, AiChatStreamEndData, AiChatStreamEventData, ChatSteeringInput } from '../../src/shared/ai-contracts'
import { renderChatBody } from '../../src/shared/chat-image-references'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export async function verifyChatBranches() {
  const chunks = new Set<(data: AiChatStreamEventData) => void>()
  const additions: ChatSteeringInput[] = []
  const aborted: string[] = []
  const endings = new Set<(data: AiChatStreamEndData) => void>()
  const snapshots = new Map<string, ChatSession>()
  const requests: AiChatParams[] = []
  const savedImages: ChatImageAttachment[][] = []
  const image: ChatImageAttachment = { id: 'upload-first', assetId: 'asset-first', name: '图 1', originalName: 'reference.png', mimeType: 'image/png', size: 68,
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNXsAAAAASUVORK5CYII=' }
  let forks = 0
  let copies = 0
  const branchGate = Promise.withResolvers<void>()
  let copied = ''
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied = text } } })
  const original: ChatSession = {
    ...createEmptySession(), id: 'branch-ui', title: '不同结局的创作尝试', nextImageNumber: 3,
    messages: [
      { id: 'user', role: 'user', content: '保留人物语气，尝试另一个结局。 〔图 1〕', images: [image], timestamp: 1,
        bodyParts: [{ type: 'text', text: '保留人物语气，尝试另一个结局。 ' }, { type: 'image_reference', assetId: image.assetId }], attachedImageIds: [image.assetId] },
      { id: 'answer', role: 'assistant', branchPointId: 'point', content: '原始讨论与结局仍然保留。', timestamp: 2, isStreaming: false },
      { id: 'later-user', role: 'user', content: '后续另一张同名图片', images: [{ ...image, id: 'upload-later', assetId: 'asset-later', name: '图 2' }], timestamp: 3 },
      { id: 'later-answer', role: 'assistant', content: '后续回复', timestamp: 4, isStreaming: false },
    ],
  }
  original.leafId = 'original-leaf'
  snapshots.set('original-leaf', structuredClone(original))
  let active = 'original-leaf'
  const versionUsers: string[] = ['user']
  const versionLeaves: string[] = ['original-leaf']
  const updateVersions = () => {
    for (const snapshot of snapshots.values()) for (const message of snapshot.messages) if (message.role === 'user' && versionUsers.includes(message.id)) message.versions = versionUsers.length > 1 ? { current: versionUsers.indexOf(message.id) + 1, branchIds: [...versionLeaves] } : undefined
  }
  let searches = 0
  window.electronAPI = {
    onAiResourceChanged: () => () => {},
    onAiChatStreamChunk: callback => { chunks.add(callback); return () => { chunks.delete(callback) } },
    aiChatSteer: async params => { additions.push(params) },
    chatListSessions: async () => [original],
    chatSearchMessages: async () => {
      searches++
      return [
        { sessionId: original.id, messageId: 'user', role: 'user', excerpt: '尝试另一个结局。' },
        { sessionId: original.id, messageId: 'answer', role: 'assistant', excerpt: '原始讨论与结局仍然保留。' },
      ]
    },
    chatBranchSession: async (_, id, point) => {
      assert(id === original.id && point === 'point', 'Branch must use the native turn boundary')
      copies++
      await branchGate.promise
      return { ...original, id: 'copied', title: '分支 · 独立结局', messages: original.messages.slice(0, 2) }
    },
    onAiChatStreamEnd: callback => { endings.add(callback); return () => { endings.delete(callback) } },
    getModelCatalog: async () => [{ id: 'fixture', name: 'Fixture', configured: true, isCustom: true, models: [{ id: 'fixture', name: 'Fixture', api: 'openai-completions', baseUrl: 'http://fixture.invalid', thinkingLevels: ['off'], isCustom: true }] }],
    getProjectUIState: async () => ({}),
    getDirectoryTree: async () => [],
    listResourceDirectory: async () => [],
    chatLoadSession: async (_, id) => id === original.id ? structuredClone(snapshots.get(active)!)
      : { ...createEmptySession(), id, title: '新会话输入' },
    chatForkBranch: async (_root, _session, userId) => {
      assert(versionUsers.includes(userId), 'Retry/edit forked from the wrong native user')
      forks++
      const id = `attempt-${forks}`
      const next = { ...structuredClone(original), leafId: id, messages: [] }
      active = id
      snapshots.set(id, next)
      return structuredClone(next)
    },
    chatSelectBranch: async (_root, _session, id) => { active = id; return structuredClone(snapshots.get(id)!) },
    aiGenerateChatTitle: async () => ({ success: true, title: '新会话输入' }),
    chatUpdateSessionTitle: async () => ({ success: true }),
    chatSaveAssets: async (_root, _session, images) => { savedImages.push(structuredClone(images)); return { success: true } },
    aiChat: async params => {
      requests.push(params)
      if (params.sessionId !== original.id) return { stream: true, requestId: params.requestId! }
      const userId = 'native-user-' + requests.length
      versionUsers.push(userId); versionLeaves.push(active)
      const { sourceText, resolvedContext, bodyParts, attachedImageIds, images } = params.inputMetadata!
      snapshots.get(active)!.messages = [{ id: userId, role: 'user', content: bodyParts ? renderChatBody(bodyParts, id => images!.find(image => image.assetId === id)!.name) : sourceText!, resolvedContext,
        bodyParts, attachedImageIds, images: images?.map(item => ({ ...item, dataUrl: image.dataUrl })), timestamp: 1 }]
      updateVersions()
      return { stream: true, requestId: params.requestId! }
    },
    aiChatAbort: async id => { aborted.push(id); return undefined },
    getTurnChangeSummary: async () => null,
  } as ElectronAPI
  const root = createRoot(document.getElementById('root')!)
  const settings = { defaultProvider: 'fixture', defaultModel: 'fixture', selectedModels: { fixture: ['fixture'] }, themeId: 'dark' } as AppSettingsState
  let sessionCommand: ChatSessionCommand | undefined
  const noop = () => {}
  const nextSessionCommand = (intent: ChatSessionCommand) => {
    sessionCommand = intent
  }
  const renderDialog = (options: { variant?: 'full' | 'sidebar' } = {}) => {
    flushSync(() => root.render(<ModelCatalogProvider root="project-a">
      <ChatDialog rootPath="project-a" appSettings={settings} selectedTextContext={null}
        variant={options.variant} sessionCommand={sessionCommand} onActiveSessionChange={noop} />
    </ModelCatalogProvider>))
  }
  const tick = async () => { await new Promise(resolve => setTimeout(resolve, 40)) }
  renderDialog()
  await tick()
  const sidebar = document.body.appendChild(document.createElement('aside'))
  const explorer = createRoot(sidebar)
  const sizing = document.head.appendChild(document.createElement('style'))
  sizing.textContent = '.chat-timeline-entry { min-height: 650px }'
  flushSync(() => explorer.render(<ChatExplorer rootPath="project-a" activeSessionId=""
    onNewSession={noop} onSessionDeleted={noop} onSessionTitleUpdated={noop}
    onSelectSession={(sessionId, messageId) => {
      nextSessionCommand({ kind: 'select', sessionId, messageId })
      renderDialog()
    }} />))
  const search = sidebar.querySelector('input')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '结局')
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 350))
  window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT))
  await new Promise(resolve => setTimeout(resolve, 350))
  assert(searches === 1, 'Metadata changes must not rescan all transcripts')
  window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT, { detail: 'content' }))
  await new Promise(resolve => setTimeout(resolve, 350))
  assert(Number(searches) === 2, 'New transcript content must refresh active search')
  const hits = sidebar.querySelectorAll<HTMLButtonElement>('.chat-search-hit')
  assert(hits.length === 2 && sidebar.querySelectorAll('mark').length === 3, 'Expected highlighted title and both message excerpts')
  for (const index of [1, 0, 1]) {
    hits[index].click()
    await tick()
    const list = document.querySelector('.chat-message-scrollbar')!
    const target = document.getElementById('chat-message-' + (index ? 'answer' : 'user'))!
    const offset = target.getBoundingClientRect().top - list.getBoundingClientRect().top
    assert(offset >= -1 && offset < 60, 'Search result missed its message: ' + offset)
  }
  explorer.unmount()
  sidebar.remove()
  sizing.remove()
  await tick()
  assert(document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Original branch did not load')
  const copy = document.querySelector<HTMLButtonElement>('#chat-message-answer .chat-copy-message')!
  copy.click()
  await tick()
  assert(copied === '原始讨论与结局仍然保留。' && copy.ariaLabel === '已复制' && copy.querySelector('.lucide-check'), 'Copy did not use just the message body or show confirmation')
  assert(!document.querySelector('[aria-label="消息版本"]'), 'Single-version message showed navigation')
  assert(!document.querySelector('button[aria-label^="引用图片"]'), 'History thumbnails must leave reference insertion to the @ menu')
  assert(getComputedStyle(document.querySelector('[aria-label="查看图 2"] img')!).objectFit === 'contain', 'History thumbnails must avoid cropping')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="查看图 2"]')!.click())
  await tick()
  assert(document.querySelector('[role="dialog"] img')?.getAttribute('alt') === 'reference.png', 'History thumbnail did not open a preview')
  assert(document.querySelectorAll('[role="dialog"] button').length === 1 && !document.querySelector('[contenteditable] [data-id]'), 'History preview must leave references to the @ menu')
  flushSync(() => document.querySelector<HTMLButtonElement>('[role="dialog"] button')!.click())
  flushSync(() => document.querySelector<HTMLButtonElement>('#chat-message-user .mention-node')!.click())
  await tick()
  assert(document.querySelector('[role="dialog"] img')?.getAttribute('alt') === 'reference.png', 'Clicking an inline reference did not open its image')
  flushSync(() => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(button => button.textContent === '关闭')!.click())
  const draft = () => document.querySelector<HTMLElement>('.mention-input')!
  draft().focus()
  document.execCommand('insertText', false, '保留这份草稿')
  await tick()
  const edit = () => flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="修改对话内容"]')!.click())
  edit()
  await tick()
  flushSync(() => document.querySelector<HTMLButtonElement>('.chat-edit-bar button')!.click())
  await tick()
  assert(draft().textContent === '保留这份草稿' && !document.querySelector('.chat-edit-bar'), 'Cancelling an edit lost the draft')
  edit()
  await tick()
  assert(forks === 0 && document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Editing created an empty version before submission')
  assert(document.querySelector('[contenteditable]')?.textContent?.includes('保留人物语气'), 'Edit lost the user draft')
  assert(document.querySelector('.chat-image-attachment img')?.getAttribute('alt') === 'reference.png' && document.querySelector('[contenteditable] [data-id="image:asset-first"]')?.textContent === '〔图 1〕', 'Editing did not restore the original attachment and its reference')
  const editor = document.querySelector<HTMLElement>('[contenteditable]')!
  editor.focus()
  const imageQuery = ' @/images/'
  document.execCommand('insertText', false, imageQuery)
  await tick()
  const candidates = [...document.querySelectorAll('.chat-mention-option .font-medium')].map(node => node.textContent)
  assert(candidates.includes('图 1') && !candidates.includes('图 2'), 'Editing candidates must include the draft image and exclude later turns')
  for (const _ of imageQuery) document.execCommand('delete')
  await tick()
  const selector = () => document.querySelector<HTMLElement>('[aria-label="消息版本"]')!
  const selectPrevious = async () => {
    flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="上一个版本"]')!.click())
    await tick()
  }
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
  await tick()
  assert(Number(forks) === 1, 'Submitting edit did not request native navigation: ' + JSON.stringify({ forks, requests: requests.length, text: document.body.innerText.slice(-800), sendDisabled: document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')?.disabled }))
  assert(savedImages.length === 0 && requests[0].inputMetadata?.images?.map(image => image.assetId).join() === 'asset-first', 'Editing saved the same upload again or attached a later same-name upload')
  assert(requests[0].inputMetadata?.bodyParts?.at(-1)?.type === 'image_reference', 'Edit lost the inline reference contract')
  flushSync(() => endings.forEach(callback => callback({ status: 'completed', requestId: requests[0].requestId! })))
  await tick()
  const timeline = document.querySelector<HTMLElement>('[aria-label="对话内容"]')!
  timeline.style.maxHeight = '240px'
  timeline.style.scrollBehavior = 'auto'
  timeline.scrollTo({ top: 60, behavior: 'instant' })
  await tick()
  const position = selector().getBoundingClientRect().bottom
  await selectPrevious()
  assert(timeline.scrollHeight > timeline.clientHeight + 200, 'Expected a long conversation')
  assert(Math.abs(selector().getBoundingClientRect().bottom - position) < 2, 'Version navigation jumped away from the controls')
  timeline.style.maxHeight = ''
  timeline.style.scrollBehavior = ''
  assert(document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Switching branches lost the original response')
  assert(draft().textContent === '保留这份草稿' && !document.querySelector('.chat-edit-bar'), 'Editing or navigating versions lost the original draft')
  const retry = document.querySelector<HTMLButtonElement>('[aria-label="重新生成"]')!
  flushSync(() => { retry.click(); retry.click() })
  await tick()
  assert(Number(forks) === 2 && requests.length === 2, 'A duplicate click created multiple retries')
  assert(savedImages.length === 0 && JSON.stringify(requests[1].inputMetadata) === JSON.stringify(requests[0].inputMetadata), 'Retry did not reuse the original attachment and reference binding')
  assert(!!requests[0].input && !Object.hasOwn(requests[0], 'messages'), 'Retry sent renderer-owned history')
  assert(requests.every(request => !Object.hasOwn(request, 'activeFilePath')), 'Chat sent the editor’s active manuscript path')
  assert(requests[1].projectPath === 'project-a', 'Active retry was not bound to its project or branch')
  flushSync(() => endings.forEach(callback => callback({ status: 'completed', requestId: requests[1].requestId! })))
  await tick()
  await selectPrevious()
  await selectPrevious()
  assert(selector().textContent?.includes('1 / 3') && document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Retry replaced an existing branch')
  assert(!selector().hasAttribute('title'), 'Branch selector should have no hover prompt')
  assert(draft().textContent === '保留这份草稿', 'Retry consumed the pending draft')
  draft().focus()
  document.execCommand('selectAll')
  document.execCommand('delete')
  await tick()
  const conversationNode = document.querySelector('[aria-label="对话内容"]')
  const renderSidebar = () => renderDialog({ variant: 'sidebar' })
  renderSidebar()
  await tick()
  const newSession = () => document.querySelector<HTMLButtonElement>('[aria-label="新建会话"]')!
  assert(newSession() && document.querySelector('[role="combobox"]'), 'Sidebar lost model selection or new session control')
  assert(!document.querySelector('[aria-label="会话分支"], [aria-label="修改当前会话标题"], [aria-label="删除当前会话"], [aria-label="展开对话导航"], [aria-label="收起对话导航"]'), 'Sidebar exposed session management controls')
  assert(document.querySelector('.chat-usage-trigger'), 'Sidebar lost the current session usage control')
  assert(!document.querySelector('.chat-header')?.textContent?.includes('Qings'), 'Sidebar exposed full-page agent metadata')
  assert(document.querySelector('[aria-label="对话内容"]') === conversationNode && document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Sidebar transition remounted or lost the conversation')
  assert(selector()?.textContent?.includes('1 / 3'), 'Sidebar lost message version navigation')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="重新生成"]')!.click())
  await tick()
  assert(!newSession().disabled, 'Sidebar blocked navigation during generation')
  const first = requests.at(-1)!.requestId!
  const input = () => document.querySelector<HTMLElement>('.mention-input')!
  const type = async (text: string) => {
    input().focus()
    document.execCommand('insertText', false, text)
    await tick()
  }
  const checkAction = (name: string) => {
    const buttons = document.querySelectorAll<HTMLButtonElement>('.chat-composer-submit')
    assert(buttons.length === 1 && buttons[0].ariaLabel === name && !buttons[0].disabled, 'Expected only ' + name)
    assert(buttons[0].querySelector(name === '发送消息' ? '.lucide-arrow-up' : '.lucide-square'), 'Unexpected composer icon')
  }
  checkAction('停止生成')
  await type('保留语气')
  checkAction('发送消息')
  input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
  await tick()
  assert(additions.length === 1 && additions[0].requestId === first && additions[0].input.content === '保留语气', 'Ctrl+Enter did not steer the running request')
  assert(!input().textContent && document.body.textContent?.includes('待追加'), 'Admission should clear just the submitted draft')
  checkAction('停止生成')
  await type('下一轮草稿')
  flushSync(() => newSession().click())
  await tick()
  assert(!document.querySelector('#chat-message-user') && !document.querySelector('[contenteditable]')?.textContent?.trim(), 'New sidebar conversation retained old messages or draft')
  assert(!aborted.length, 'Navigation aborted a request')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="切换会话"]')!.click())
  await tick()
  assert([...document.querySelectorAll('[role="option"]')].some(item => item.textContent?.includes('生成中')), 'Sidebar lost the background run')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="切换会话"]')!.click())
  await tick()
  const emit = (requestId: string, chunk: AiChatStreamEventData['chunk']) => flushSync(() => chunks.forEach(listener => listener({ requestId, chunk })))
  emit(first, { type: 'steering_delivered', id: additions[0].id })
  emit(first, { type: 'session_event', event: { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: '第一会话回复' } } })
  assert(!document.body.textContent?.includes('第一会话回复'), 'Background chunks leaked')
  input().focus()
  document.execCommand('insertText', false, '@/images/')
  await tick()
  assert(document.querySelector('.aw-popover [role="status"]')?.textContent === '暂无图片', 'A new chat must not list images from the previous chat')
  assert(!document.querySelector('.chat-mention-option'), 'An empty chat image directory must not offer old images')
  assert([...snapshots.values()].some(snapshot => snapshot.id === original.id && snapshot.messages.length > 0), 'New sidebar conversation did not save the previous conversation')
  input().focus()
  document.execCommand('selectAll')
  await type('新会话输入')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
  await tick()
  const second = requests.at(-1)!
  assert(second.sessionId !== original.id && second.requestId !== first, 'New session did not start independently')
  nextSessionCommand({ kind: 'select', sessionId: original.id })
  renderDialog()
  await tick()
  assert(document.body.textContent?.includes('第一会话回复') && document.body.textContent.includes('保留语气'), 'Missing live background messages')
  assert(input().textContent === '下一轮草稿', 'Did not restore the session draft')
  assert(!aborted.length, 'Returning to a live session detached the stream')
  checkAction('发送消息')
  input().focus()
  document.execCommand('selectAll')
  document.execCommand('delete')
  await tick()
  checkAction('停止生成')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="停止生成"]')!.click())
  await tick()
  assert(aborted.length === 1 && aborted[0] === first, 'Stop was not isolated')
  nextSessionCommand({ kind: 'select', sessionId: second.sessionId! })
  renderDialog()
  await tick()
  assert(document.querySelector('[aria-label="停止生成"]') && document.body.textContent?.includes('新会话输入'), 'Stopping a different session cancelled this one')
  await type('不要丢失')
  checkAction('发送消息')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
  await tick()
  checkAction('停止生成')
  assert(additions.at(-1)?.requestId === second.requestId && requests.at(-1) === second, 'Send opened a separate turn instead of steering')
  flushSync(() => endings.forEach(callback => callback({ status: 'failed', requestId: second.requestId! })))
  await tick()
  assert(document.body.textContent?.includes('未发送'), 'Failed generation discarded undelivered steering')
  flushSync(() => [...document.querySelectorAll('button')].find(button => button.textContent === '恢复到输入框')!.click())
  await tick()
  assert(input().textContent === '不要丢失', 'Undelivered input not restored')
  nextSessionCommand({ kind: 'deleted', sessionId: original.id })
  renderDialog()
  await tick()
  active = 'original-leaf'
  nextSessionCommand({ kind: 'select', sessionId: original.id })
  renderDialog()
  await tick()
  // Leave this representative view mounted for optional screenshot capture.
  document.querySelector<HTMLElement>('[aria-label="对话内容"]')!.scrollTo({ top: 0, behavior: 'instant' })
  await tick()
  assert(selector()?.textContent?.includes('1 / 4'), 'Reload lost saved message versions')
  nextSessionCommand({ kind: 'title', sessionId: original.id, title: '侧栏修改标题' })
  renderDialog(); await tick()
  assert(document.querySelector('.chat-header')?.textContent?.includes('侧栏修改标题'), 'Sidebar rename did not update the active conversation')
  nextSessionCommand({ kind: 'deleted', sessionId: 'another-session' })
  renderDialog(); await tick()
  assert(document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Deleting another conversation cleared this one')
  for (const kind of ['new', 'deleted'] as const) {
    nextSessionCommand(kind === 'new' ? { kind } : { kind, sessionId: original.id })
    renderDialog(); await tick()
    assert(!document.body.textContent?.includes('原始讨论与结局仍然保留'), `Sidebar ${kind} retained the previous conversation`)
    nextSessionCommand({ kind: 'select', sessionId: original.id })
    renderDialog(); await tick()
    assert(document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Sidebar could not reload the conversation')
  }
  const branch = document.querySelector<HTMLButtonElement>('#chat-message-answer .chat-branch-action')!
  flushSync(() => { branch.click(); branch.click() })
  await tick()
  assert(branch.disabled && branch.getAttribute('aria-busy') === 'true' && copies === 1, 'Missing branch progress or duplicate branch')
  branchGate.resolve()
  await tick()
  assert(document.body.textContent?.includes('分支 · 独立结局') && !document.body.textContent.includes('后续回复'), 'Branch did not open at the chosen response')
  return 'Verified real chat UI: editing, version navigation, concurrent sessions, isolated streams and drafts, steering recovery and independent branches.'
}
