import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ChatDialog } from '../../src/renderer/src/features/chat/ChatDialog'
import { ModelCatalogProvider } from '../../src/renderer/src/modelProviders'
import { createEmptySession, type ChatSessionCommand } from '../../src/renderer/src/features/chat/chat-state'
import type { ElectronAPI } from '../../src/shared/electron-api'
import type { AppSettingsState, ChatSession, ChatImageAttachment } from '../../src/renderer/src/global'
import type { AiChatParams, AiChatStreamEndData } from '../../src/shared/ai-contracts'
import { renderChatBody } from '../../src/shared/chat-image-references'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export async function verifyChatBranches() {
  const endings = new Set<(data: AiChatStreamEndData) => void>()
  const snapshots = new Map<string, ChatSession>()
  const requests: AiChatParams[] = []
  const savedImages: ChatImageAttachment[][] = []
  const image: ChatImageAttachment = { id: 'upload-first', assetId: 'asset-first', name: '图 1', originalName: 'reference.png', mimeType: 'image/png', size: 68,
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNXsAAAAASUVORK5CYII=' }
  let forks = 0
  const original: ChatSession = {
    ...createEmptySession(), id: 'branch-ui', title: '不同结局的创作尝试', nextImageNumber: 3,
    messages: [
      { id: 'user', role: 'user', content: '保留人物语气，尝试另一个结局。 〔图 1〕', images: [image], timestamp: 1,
        bodyParts: [{ type: 'text', text: '保留人物语气，尝试另一个结局。 ' }, { type: 'image_reference', assetId: image.assetId }], attachedImageIds: [image.assetId] },
      { id: 'answer', role: 'assistant', content: '原始讨论与结局仍然保留。', timestamp: 2, isStreaming: false },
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
  window.electronAPI = {
    onAiResourceChanged: () => () => {},
    onAiChatStreamChunk: () => () => {},
    onAiChatStreamEnd: callback => { endings.add(callback); return () => { endings.delete(callback) } },
    getModelCatalog: async () => [{ id: 'fixture', name: 'Fixture', configured: true, isCustom: true, models: [{ id: 'fixture', name: 'Fixture', api: 'openai-completions', baseUrl: 'http://fixture.invalid', thinkingLevels: ['off'], isCustom: true }] }],
    getProjectUIState: async () => ({}), hasApiKey: async () => true,
    getDirectoryTree: async () => [],
    listResourceDirectory: async () => [],
    chatLoadSession: async () => structuredClone(snapshots.get(active)!),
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
    aiGenerateChatTitle: async () => ({ success: true, title: original.title }),
    chatUpdateSessionTitle: async () => ({ success: true }),
    chatSaveAssets: async (_root, _session, images) => { savedImages.push(structuredClone(images)); return { success: true } },
    aiChat: async params => {
      requests.push(params)
      const userId = 'native-user-' + requests.length
      versionUsers.push(userId); versionLeaves.push(active)
      const { sourceText, resolvedContext, bodyParts, attachedImageIds, images } = params.inputMetadata!
      snapshots.get(active)!.messages = [{ id: userId, role: 'user', content: bodyParts ? renderChatBody(bodyParts, id => images!.find(image => image.assetId === id)!.name) : sourceText!, resolvedContext,
        bodyParts, attachedImageIds, images: images?.map(item => ({ ...item, dataUrl: image.dataUrl })), timestamp: 1 }]
      updateVersions()
      return { stream: true, requestId: params.requestId! }
    },
    aiChatAbort: async () => undefined,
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
  nextSessionCommand({ kind: 'select', sessionId: original.id })
  renderDialog()
  await tick()
  assert(document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Original branch did not load')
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
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="修改对话内容"]')!.click())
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
  await selectPrevious()
  assert(document.body.textContent?.includes('原始讨论与结局仍然保留'), 'Switching branches lost the original response')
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
  assert(newSession().disabled, 'Sidebar allowed resetting an active generation')
  flushSync(() => endings.forEach(callback => callback({ status: 'completed', requestId: requests.at(-1)!.requestId! })))
  await tick()
  flushSync(() => newSession().click())
  await tick()
  assert(!document.querySelector('#chat-message-user') && !document.querySelector('[contenteditable]')?.textContent?.trim(), 'New sidebar conversation retained old messages or draft')
  editor.focus()
  document.execCommand('insertText', false, '@/images/')
  await tick()
  assert(document.querySelector('.aw-popover [role="status"]')?.textContent === '暂无图片', 'A new chat must not list images from the previous chat')
  assert(!document.querySelector('.chat-mention-option'), 'An empty chat image directory must not offer old images')
  assert([...snapshots.values()].some(snapshot => snapshot.id === original.id && snapshot.messages.length > 0), 'New sidebar conversation did not save the previous conversation')
  renderDialog()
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
  return 'Verified real chat UI: edit drafts, retry branches, original response restoration, duplicate-click guard, active-run controls and current-user-only requests.'
}
