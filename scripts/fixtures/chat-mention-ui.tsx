import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { MentionInput, type ChatComposerSubmission } from '../../src/renderer/src/features/chat/MentionInput'
import { createMentionResolver, resolveMentionsToContext } from '../../src/renderer/src/features/chat/mentionResolver'
import { createEmptySession, prepareUserTurn, buildUserAiContent } from '../../src/renderer/src/features/chat/chat-state'
import type { ChatImageAttachment, ChatBodyPart, ResourceDirectoryEntry } from '../../src/shared/app-contracts'

export async function verifyChatMentionUi() {
  const assert = (value: unknown, message: string) => { if (!value) throw new Error(message) }
  const tick = () => new Promise(resolve => setTimeout(resolve, 50))
  const selection = { text: '选中正文', sourcePath: '/fiction/第一章.md', startOffset: 10, endOffset: 14, offset: 3, limit: 1, sequence: 1 }
  const directories = new Map<string, ResourceDirectoryEntry[]>()
  const directory = (path: string, folders: string[], files: string[] = []) => directories.set(path, [
    ...folders.map(name => ({ name, path: `${path === '/' ? '' : path}/${name}`, kind: 'directory' as const })),
    ...files.map(name => ({ name, path: `${path}/${name}`, kind: 'file' as const })),
  ])
  directory('/', ['fiction', 'backstage', 'skill', 'memory'])
  directory('/fiction', ['有 空格'], ['第一章.md', '有 空格.md', '章节1.md', '1号资料.md', ...Array.from({ length: 20 }, (_, i) => `章节${i}.md`).filter(name => name !== '章节1.md')])
  directory('/fiction/有 空格', [], ['第@一章.md'])
  directory('/backstage', ['主线'])
  directory('/backstage/主线', [], ['开场.md'])
  directory('/skill', ['demo'])
  directory('/skill/demo', [], ['SKILL.md'])
  directory('/memory', [], ['资料.md'])
  let notify: Parameters<typeof window.electronAPI.onAiResourceChanged>[0] | undefined
  let waitForSketch: Promise<void> | undefined
  Object.assign(window, { electronAPI: {
    listResourceDirectory: async (path: string) => {
      if (path === '/backstage') await waitForSketch
      return directories.get(path) ?? []
    },
    onAiResourceChanged: (callback: typeof notify) => { notify = callback; return () => { notify = undefined } },
  } })
  let payload: ChatComposerSubmission | undefined
  let previousImages: ChatImageAttachment[] = []
  let nextImageNumber = 1
  const root = createRoot(document.getElementById('root')!)
  const render = (context: typeof selection | null, draftText?: string, draftResetKey?: number, draftBodyParts?: ChatBodyPart[]) => flushSync(() => root.render(<MentionInput projectRef="project" selectedTextContext={context} previousImages={previousImages} nextImageNumber={nextImageNumber} draftText={draftText} draftResetKey={draftResetKey} draftBodyParts={draftBodyParts} onSend={value => { payload = value }} />))
  render(null)
  await tick()
  const editor = document.querySelector<HTMLElement>('[contenteditable]')!
  const sendButton = document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!
  const sendIcon = sendButton.querySelector('svg.lucide-arrow-up')
  assert(sendButton.disabled && getComputedStyle(sendButton).opacity === '1', 'The empty composer should show the send icon at full opacity while keeping send disabled')
  assert(sendIcon && sendIcon.getBoundingClientRect().width === 18 && sendIcon.getAttribute('stroke-width') === '2', 'The upward send arrow should render at 18px with its default stroke')
  const openAdd = async () => {
    document.querySelector<HTMLButtonElement>('.chat-composer-icon')!.click()
    await tick()
  }
  const chooseContext = async (label: string) => {
    const item = [...document.querySelectorAll<HTMLButtonElement>('.chat-add-menu button')].find(button => button.textContent === label)
    assert(item && !item.disabled, 'Missing context action ' + label)
    item!.click()
    await tick()
  }
  await openAdd()
  assert(document.activeElement?.textContent === '添加图片', 'Context menu must focus its first action')
  await chooseContext('引用文件')
  await chooseContext('fiction')
  await chooseContext('有 空格.md')
  assert(document.querySelector('.chat-reference summary')?.textContent === '有 空格.md', 'File chip did not preserve the filename')
  sendButton.click()
  await tick()
  assert(payload?.text === '@"/fiction/有 空格.md"' && payload.mentions[0] === '/fiction/有 空格.md', 'File chip lost its virtual path')
  document.querySelector<HTMLButtonElement>('.chat-reference button')!.click()
  await tick()
  assert(sendButton.disabled && !document.querySelector('.chat-reference'), 'Removing a reference must clear the pending attachment')
  // Handoff appends a real mention, preserving the existing draft and its caret-independent suffix.
  editor.focus(); document.execCommand('insertText', false, '保留草稿')
  document.execCommand('selectAll'); await tick()
  render(selection)
  await tick(); await tick()
  assert(editor.textContent === '保留草稿 @selectedText ', 'Selection handoff overwrote the draft or failed to append')
  assert(editor.querySelectorAll('[data-id="selectedText"]').length === 1 && document.activeElement === editor, 'Handoff did not focus the composer with a mention chip')
  render({ ...selection, text: '编辑后正文' })
  await tick()
  assert(editor.textContent === '保留草稿 @selectedText ', 'Live source edits duplicated the mention')
  render({ ...selection, sequence: 2 })
  await tick()
  assert(editor.querySelectorAll('[data-id="selectedText"]').length === 1, 'Repeated handoff duplicated an existing mention')
  editor.focus(); document.execCommand('selectAll'); document.execCommand('delete')
  render({ ...selection, sequence: 2, text: '又一次正文编辑' })
  await tick()
  assert(!editor.textContent, 'Live source edits restored a deliberately removed mention')
  await openAdd()
  await chooseContext('引用当前选区')
  assert(document.querySelector('.chat-reference blockquote')?.textContent === '又一次正文编辑', 'Selection chip did not preview the current source')
  sendButton.click()
  await tick()
  assert(payload?.text === '@selectedText' && payload.mentions.includes('selectedText'), 'Selection was not submitted through the mention resolver')
  render({ ...selection, sequence: 3 }, '草稿末尾', 1)
  // Simulate initial chat/project draft reset before the scheduled insertion.
  render({ ...selection, sequence: 3 }, '重置后的草稿', 2)
  await tick(); await tick()
  assert(editor.textContent === '重置后的草稿 @selectedText ', 'Draft reset lost the pending selection handoff: ' + editor.innerHTML)
  render({ ...selection, sequence: 4 }, '@selectedText 已手动填写', 3)
  await tick(); await tick()
  assert(editor.textContent === '@selectedText 已手动填写' && !editor.querySelector('[data-type="mention"]'), 'Handoff duplicated an existing plain-text selection reference')
  editor.focus(); document.execCommand('selectAll'); document.execCommand('delete')
  render(selection)
  await tick(); await tick()
  editor.focus(); document.execCommand('selectAll'); document.execCommand('delete')
  await tick()
  document.getElementById('root')!.classList.add('app-shell')
  document.documentElement.style.setProperty('--aw-active-bg', 'rgb(40, 60, 100)')
  const press = async (key: string) => {
    editor.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    await tick()
  }
  editor.focus()
  document.execCommand('insertText', false, '@/fiction/')
  await tick()
  await press('ArrowDown')
  const options = [...document.querySelectorAll<HTMLButtonElement>('.chat-mention-option')]
  assert(options[1].getAttribute('aria-current') === 'true', 'ArrowDown did not select the second candidate')
  assert(getComputedStyle(options[1].parentElement!).backgroundColor === 'rgb(40, 60, 100)', 'Keyboard selection does not highlight the entire candidate')
  assert(getComputedStyle(options[0].parentElement!).backgroundColor !== 'rgb(40, 60, 100)', 'Previous candidate kept its keyboard highlight')
  await press('ArrowUp')
  assert(options[0].getAttribute('aria-current') === 'true', 'ArrowUp did not select the first candidate')
  const directoryRow = options[0].parentElement!
  assert(getComputedStyle(directoryRow).backgroundColor === 'rgb(40, 60, 100)', 'Directory selection does not highlight the entire row')
  for (const button of directoryRow.querySelectorAll('button')) {
    assert(getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)', 'A directory control paints a separate background over its row')
  }
  await press('ArrowUp')
  assert(options[0].getAttribute('aria-current') === 'true', 'ArrowUp moved before the first candidate')
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true, bubbles: true, cancelable: true }))
  await tick()
  assert(options[0].getAttribute('aria-current') === 'true', 'IME navigation changed the selected resource')
  const list = options[0].closest('.aw-popover')!
  const surface = document.querySelector('.chat-composer-surface')!
  for (const width of [1100, 380]) {
    document.getElementById('root')!.style.width = `${width}px`
    await tick()
    const popupBounds = list.getBoundingClientRect()
    const inputBounds = surface.getBoundingClientRect()
    assert(Math.abs(popupBounds.left - inputBounds.left) < 1 && Math.abs(popupBounds.width - inputBounds.width) < 1, `Candidate list does not align with input at ${width}px`)
  }
  for (let i = 0; i < options.length + 1; i++) await press('ArrowDown')
  assert(options.at(-1)!.getAttribute('aria-current') === 'true', 'ArrowDown did not stop at the last candidate')
  assert(list.scrollTop > 0 && options.at(-1)!.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1, 'Keyboard selection did not scroll into view')
  await press('Enter')
  assert(editor.querySelector('[data-type="mention"]')?.getAttribute('data-id') === '/fiction/章节19.md', 'Enter did not insert the selected candidate')
  document.execCommand('insertText', false, '@/fiction/有')
  await tick()
  assert(document.querySelectorAll('.chat-mention-option').length === 2, 'Query did not filter by the current directory prefix')
  await press('Tab')
  assert(editor.textContent?.endsWith('@"/fiction/有 空格/'), 'Tab did not expand the selected directory with quotes')
  assert(document.querySelectorAll('.chat-mention-option').length === 1, 'Directory expansion did not show its children')
  await press('Tab')
  assert(editor.querySelectorAll('[data-type="mention"]').length === 2 && editor.textContent?.includes('/fiction/有 空格/第@一章.md'), 'Tab did not insert the nested file')
  document.execCommand('insertText', false, '@')
  await tick()
  await press('Escape')
  assert(!document.querySelector('.chat-mention-option'), 'Escape did not dismiss candidates')
  document.execCommand('selectAll')
  document.execCommand('delete')
  await tick()
  const startQuery = async (query: string) => {
    editor.focus()
    document.execCommand('insertText', false, query)
    await tick()
  }
  const choose = async (query: string, label: string) => {
    await startQuery(query)
    const button = [...document.querySelectorAll<HTMLButtonElement>('.chat-mention-option')].find(node => node.querySelector('.font-medium')?.textContent === label)
    assert(button, `Missing path candidate: ${label}`)
    button!.click()
    await tick()
  }
  const candidateLabels = () => [...document.querySelectorAll('.chat-mention-option .font-medium')].map(node => node.textContent)
  await startQuery('@')
  for (const segment of ['/fiction', '/', '1']) await startQuery(segment)
  assert(candidateLabels()[0] === '@/fiction/1号资料.md' && candidateLabels().includes('@/fiction/章节1.md'), 'Typing a partial name must show prefix matches first, followed by names containing it')
  await startQuery('9')
  assert(candidateLabels().join(' ') === '@/fiction/章节19.md', 'Continuing to type did not narrow the current directory candidates')
  document.execCommand('delete')
  await tick()
  assert(candidateLabels().includes('@/fiction/章节1.md'), 'Deleting part of the query did not restore matching candidates')
  document.execCommand('selectAll')
  document.execCommand('delete')
  let finishSketch!: () => void
  waitForSketch = new Promise<void>(resolve => { finishSketch = resolve })
  await startQuery('@/backstage/')
  document.execCommand('selectAll')
  await startQuery('@/memory/')
  finishSketch()
  await tick()
  assert(document.querySelector('.chat-mention-option .font-medium')?.textContent === '@/memory/资料.md', 'A stale directory response replaced the current candidates')
  document.execCommand('selectAll')
  document.execCommand('delete')
  await startQuery('@')
  assert(candidateLabels().join(' ') === '@selectedText @/images @/fiction @/backstage @/skill @/memory', 'Root must show the chat image folder alongside VFS mounts and the selection')
  document.querySelector<HTMLButtonElement>('[aria-label="展开 /skill"]')!.click()
  await tick()
  assert(editor.textContent === '@/skill/', 'Mouse expansion did not append a slash')
  await press('Tab')
  await press('Enter')
  await choose('@/backstage/主线/开', '@/backstage/主线/开场.md')
  await choose('@/backstage/主线/开', '@/backstage/主线/开场.md')
  await choose('@/backstage/主', '@/backstage/主线')
  await choose('@"/fiction/有 空', '@/fiction/有 空格.md')
  await startQuery('@/memory/')
  directory('/memory', [], ['新资料.md'])
  notify?.({ projectRef: 'project', scope: 'workspace', resourceId: '/memory/新资料.md', revision: 1, kind: 'structure' })
  await tick()
  assert(document.querySelector('.chat-mention-option .font-medium')?.textContent === '@/memory/新资料.md', 'An open directory did not refresh after a resource change')
  await press('Enter')
  await choose('@', '@selectedText')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
  assert(payload, 'Composer did not send')
  const sent = payload!
  assert(sent.text.split('@/backstage/主线/开场.md').length === 3, 'Repeated path mentions were lost')
  assert(sent.text.includes('@"/fiction/有 空格.md"'), 'Space path did not retain quoted syntax')
  assert(sent.text.includes('@/skill/demo/SKILL.md') && sent.text.includes('@/backstage/主线 ') && sent.text.includes('@/memory/新资料.md'), 'Sent text lost full directory or file paths')
  assert(sent.mentions.filter(name => name === '/backstage/主线/开场.md').length === 1, 'Mention identities were not deduplicated')
  const resolved = await resolveMentionsToContext(sent.mentions, createMentionResolver(selection))
  const user = prepareUserTurn({ session: createEmptySession(), text: sent.text, images: [], context: resolved.context }).session.messages[0]
  const input = buildUserAiContent(user)
  assert(typeof input === 'string' && input.includes('<SelectedText path="/fiction/第一章.md" offset="3" limit="1">\n选中正文\n</SelectedText>'), 'Selection snapshot did not reach model input')
  assert(!String(input).includes('引用上下文') && !String(input).includes('@selectedText'), 'Selection was appended rather than replaced')
  const sendAndCheck = async (expected: string, scenario: string) => {
    await tick()
    assert(!document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.disabled, `${scenario}: send button is disabled; input: ${editor.innerHTML}`)
    flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
    assert(payload?.text === expected, `${scenario}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(payload?.text)}`)
    editor.focus(); document.execCommand('selectAll'); document.execCommand('delete')
    await tick()
  }
  const paste = async (text: string, html?: string) => {
    editor.focus()
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    if (html) clipboardData.setData('text/html', html)
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    await tick()
  }
  editor.focus(); document.execCommand('selectAll'); document.execCommand('delete')
  document.execCommand('insertText', false, '第一段')
  await press('Enter')
  await press('Enter')
  document.execCommand('insertText', false, '第二段')
  assert(editor.querySelectorAll('p').length === 3, 'Enter must create a visible empty line between paragraphs')
  await sendAndCheck('第一段\n\n第二段', 'Typed blank line must not multiply on send')
  await paste('第一行\n第二行\n\n第四行\n\n\n第七行')
  await sendAndCheck('第一行\n第二行\n\n第四行\n\n\n第七行', 'Plain-text paste must preserve every newline')
  await paste('第一行\n第二行\n\n第四行', '<p>第一行<br>第二行</p><p></p><p>第四行</p>')
  await sendAndCheck('第一行\n第二行\n\n第四行', 'Rich paste must preserve mixed hard breaks and paragraphs')
  render(selection, '第一段\n\n第二段', 1)
  await tick()
  await sendAndCheck('第一段\n\n第二段', 'Editing and resending must preserve blank lines')
  const canvas = document.createElement('canvas')
  const pasteImage = async (width: number, height: number) => {
    canvas.width = width
    canvas.height = height
    const png = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'))
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([png], '截图.png', { type: 'image/png' }))
    clipboardData.setData('text/html', '<img src="https://example.invalid/different.png">')
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    await tick(); await tick()
  }
  nextImageNumber = 3
  render(null, '', 4)
  await tick()
  editor.focus()
  await pasteImage(160, 90)
  const pasted = document.querySelector<HTMLButtonElement>('.chat-image-attachment button')
  assert(pasted && !editor.querySelector('img'), 'Clipboard image must become one attachment')
  await pasteImage(90, 160)
  const thumbnails = document.querySelectorAll('.chat-image-attachment')
  assert(thumbnails.length === 2 && [...thumbnails].every(thumb => !thumb.textContent?.trim()), 'Pending thumbnails must show the image without labels')
  for (const [index, sourceRatio] of [160 / 90, 90 / 160].entries()) {
    const thumb = thumbnails[index].querySelector('img')!
    const { width, height } = thumb.getBoundingClientRect()
    const naturalRatio = thumb.naturalWidth / thumb.naturalHeight
    assert(naturalRatio === sourceRatio && Math.abs(width / height - sourceRatio) < 0.03 && getComputedStyle(thumb).objectFit === 'contain',
      `Thumbnail must match the original ${sourceRatio} ratio without cropping. Native ${thumb.naturalWidth}×${thumb.naturalHeight}, displayed ${width}×${height}, fit ${getComputedStyle(thumb).objectFit}`)
  }
  pasted!.click()
  await tick()
  const preview = document.querySelector('[role="dialog"]')
  assert(preview?.querySelector('img')?.src === pasted!.querySelector('img')?.src, 'Clicking the thumbnail must preview its image')
  assert(!editor.querySelector('[data-type="mention"]') && preview?.querySelectorAll('button').length === 1, 'Opening the preview must leave references to the @ menu')
  preview!.querySelector<HTMLButtonElement>('button')!.click()
  await tick()
  await startQuery('@')
  assert(candidateLabels().includes('@/images') && !candidateLabels().includes('图 4'), 'Pending pictures must be grouped inside the image folder')
  await press('Enter')
  assert(editor.textContent === '@/images/' && candidateLabels().includes('图 4'), 'Enter must open the chat image folder')
  await choose('截图', '图 4')
  assert(editor.querySelector('[data-type="mention"]')?.textContent === '〔图 4〕', 'Draft numbering must continue from the session')
  thumbnails[0].querySelector<HTMLButtonElement>('.chat-image-remove')!.click()
  await tick()
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
  const pastedImage = payload?.images[0]
  assert(pastedImage?.dataUrl.startsWith('data:image/png;base64,') && payload?.images.length === 1, 'Clipboard attachment did not submit actual image bytes')
  assert(payload?.text === '〔图 3〕', 'Removing the first attachment must update the remaining reference number')
  assert(payload?.bodyParts?.[0].type === 'image_reference' && payload.bodyParts[0].assetId === pastedImage?.assetId, 'Clipboard reference lost its attachment identity')
  previousImages = [{ ...pastedImage!, assetId: 'picture-a', name: '图 1' }, { ...pastedImage!, assetId: 'picture-b', name: '图 2' }]
  render(null, '', 5)
  await tick()
  await choose('@', '@/images')
  assert(editor.textContent === '@/images/', 'Clicking the image folder must open it')
  await choose('截图', '图 2')
  await choose('@/images/截图', '图 1')
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click())
  const ids = payload?.bodyParts?.flatMap(part => part.type === 'image_reference' ? [part.assetId] : [])
  assert(ids?.join(',') === 'picture-b,picture-a' && !payload?.images.length, 'Same-name image references lost their chosen order')
  render(null, payload?.text, 6, payload?.bodyParts)
  await tick()
  assert([...editor.querySelectorAll('[data-id]')].map(node => node.getAttribute('data-id')).join(',') === 'image:picture-b,image:picture-a', 'Editing did not restore both image references')
  const annotation = {
    id: 'first', path: '/fiction/第一章.md', quote: '我知道了 @selectedText', original: '我知道了',
    comment: '犹豫', line: 3, column: 2, from: 8, resolved: false, detached: false,
  }
  const batch = [annotation, { ...annotation, id: 'second', line: 8, from: 120, comment: '已经决定' }]
  flushSync(() => root.render(<MentionInput projectRef="project" selectedTextContext={null} previousImages={[]}
    draftText="保留对白" draftResetKey={7} annotationBatch={batch} onSend={value => { payload = value }} />))
  await tick()
  sendButton.click()
  assert(payload?.text === '保留对白' && !payload.mentions.length, 'Quoted manuscript generated a mention')
  const turn = prepareUserTurn({
    session: createEmptySession(), text: payload!.text + ' @selectedText', images: [], annotations: payload!.annotations,
    context: '<SelectedText path="/fiction/第一章.md" offset="1" limit="1">普通引用</SelectedText>',
  })
  annotation.comment = '后来改动'
  const content = buildUserAiContent(turn.session.messages.at(-1)!)
  assert(typeof content === 'string' && content.startsWith('保留对白 <SelectedText') &&
    content.includes('第 3 行，第 2 列') && content.includes('第 8 行，第 2 列') && content.includes('犹豫') &&
    content.indexOf('犹豫') < content.indexOf('已经决定') && content.split('我知道了 @selectedText').length === 3,
    'Sent batch lost the instruction, positions or original excerpt when combined with a selection')
  const streaming = (annotations: typeof batch) => flushSync(() => root.render(
    <MentionInput projectRef="project" selectedTextContext={null} previousImages={[]} draftText="  " draftResetKey={8}
      isStreaming canAppend annotationBatch={annotations} onSend={value => { payload = value }} />
  ))
  const action = (label: string) => assert(document.querySelectorAll('.chat-composer-submit').length === 1 &&
    sendButton.ariaLabel === label && !sendButton.disabled, 'Expected single composer action ' + label)
  streaming([])
  await tick()
  action('停止生成')
  streaming(batch)
  action('发送消息')
  streaming([])
  action('停止生成')
  await openAdd()
  await chooseContext('引用文件')
  await chooseContext('fiction')
  await chooseContext('有 空格.md')
  action('发送消息')
  document.querySelector<HTMLButtonElement>('.chat-reference button')!.click()
  await tick()
  action('停止生成')
  await pasteImage(90, 160)
  action('发送消息')
  document.querySelector<HTMLButtonElement>('.chat-image-remove')!.click()
  await tick()
  action('停止生成')
  root.unmount()
  return 'Verified path navigation, clipboard attachments and preview, chat image folder navigation and same-name references, and draft restoration.'
}
