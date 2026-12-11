import { emptyUsage } from '../../src/shared/token-usage'
import React, { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useChatSession } from '../../src/renderer/src/features/chat/useChatSession'
import { useChatStream } from '../../src/renderer/src/features/chat/useChatStream'
import { createEmptySession, prepareUserTurn } from '../../src/renderer/src/features/chat/chat-state'
import { ToolMessage } from '../../src/renderer/src/features/chat/ToolMessage'
import { ChatMessage } from '../../src/renderer/src/features/chat/ChatMessage'
import { ToastContainer } from '../../src/renderer/src/components/ToastNotification'
import { ToastProvider, useToast } from '../../src/renderer/src/utils/toastManager'
import type { ElectronAPI } from '../../src/shared/electron-api'
import type { AiChatStreamEventData, AiChatStreamEndData, UsageReport } from '../../src/shared/ai-contracts'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const usageReport = (input: number, output: number): UsageReport => ({ usage: { ...emptyUsage(), input, output, totalTokens: input + output }, stages: [] })
const contentChunk = (delta: string): import('../../src/shared/ai-contracts').ChatStreamChunk => {
  return { type: 'session_event', event: { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } } }
}
export async function verifyChatLifecycle() {
  const chunks = new Set<(data: AiChatStreamEventData) => void>()
  const endings = new Set<(data: AiChatStreamEndData) => void>()
  const reads: Array<{ root: string; id: string }> = []
  const aborted: string[] = []
  let failSave = false
  let abortUsage: UsageReport | undefined
  let abortWait: Promise<void> | undefined
  let titleWait: Promise<Awaited<ReturnType<ElectronAPI['aiGenerateChatTitle']>>> | undefined
  const titleWrites: string[] = []
  const diagnostics: string[] = []
  let titleCalls = 0
  window.electronAPI = {
    onAiChatStreamChunk: callback => { chunks.add(callback); return () => { chunks.delete(callback) } },
    onAiChatStreamEnd: callback => { endings.add(callback); return () => { endings.delete(callback) } },
    chatLoadSession: async (root, id) => {
      if (failSave) throw new Error('read failed')
      reads.push({ root, id })
      return null
    },
    aiChatAbort: async id => { aborted.push(id); await abortWait; return abortUsage },
    aiGenerateChatTitle: async () => { titleCalls++; return titleWait ?? { success: true, title: '生成的标题' } },
    chatUpdateSessionTitle: async (_root, _id, title) => { titleWrites.push(title); return { success: true } },
    reportError: async (_area, detail) => { diagnostics.push(detail) },
  } as ElectronAPI
  let state: ReturnType<typeof useChatSession>
  let stream: ReturnType<typeof useChatStream>
  function Harness({ project }: { project: string }) {
    state = useChatSession(project)
    stream = useChatStream(project, state)
    const { toasts, dismissToast } = useToast()
    return <ToastContainer toasts={toasts} onDismiss={dismissToast} />
  }
  const root = createRoot(document.getElementById('root')!)
  const render = (project: string) => flushSync(() => root.render(<StrictMode><ToastProvider><Harness project={project} /></ToastProvider></StrictMode>))
  const tick = () => new Promise(resolve => setTimeout(resolve, 0))
  render('project-a')
  assert(chunks.size === 1 && endings.size === 1, 'StrictMode duplicated subscriptions')
  const session = createEmptySession()
  session.id = 'first'
  session.messages = [{ id: 'user', role: 'user', content: 'hello', timestamp: 1 }]
  session.usage = usageReport(10, 5)
  let requestId: string
  flushSync(() => {
    state.setSession(session)
    requestId = stream.beginRequest()!
    assert(stream.beginRequest() === null, 'Two sends were admitted before React rendered')
  })
  const usage = usageReport(3, 2)
  const emit = (data: AiChatStreamEventData) => chunks.forEach(callback => callback(data))
  emit({ requestId: 'stale', chunk: contentChunk('ignored') })
  // Both chunks arrive in the same browser task, without a React render between them.
  emit({ requestId, chunk: contentChunk('one') })
  emit({ requestId, chunk: contentChunk(' two') })
  assert(state.sessionRef.current.messages.length === 2, 'Batched chunks lost or duplicated messages')
  assert(state.sessionRef.current.messages[1].role === 'assistant' && state.sessionRef.current.messages[1].content === 'one two', 'Batched chunks lost content')
  flushSync(() => emit({ requestId, chunk: { type: 'usage', usage } }))
  assert(stream.sessionTokenUsage.usage.totalTokens === 20, 'Live usage did not include completed turns')
  assert(state.sessionRef.current.usage.usage.totalTokens === 15, 'Live usage was prematurely persisted')
  flushSync(() => emit({ requestId: 'stale', chunk: { type: 'context_usage', contextTokens: 999 } }))
  assert(state.sessionRef.current.contextTokens === undefined, 'Stale request changed current context')
  const breakdown = { systemPrompt: 1560, toolDefinitions: 2400, source: 'api' } as const
  flushSync(() => emit({ requestId, chunk: { type: 'context_usage', contextTokens: 40960, lastInputTokens: 40000, contextBreakdown: breakdown } }))
  assert(state.sessionRef.current.contextTokens === 40960, 'Native context usage was not applied')
  assert(state.sessionRef.current.contextBreakdown === breakdown, 'Live context estimates were not applied')
  assert(state.sessionRef.current.lastInputTokens === 40000, 'Last input usage was not applied')
  assert(stream.sessionTokenUsage.usage.totalTokens === 20, 'Context usage was counted as cumulative consumption')
  flushSync(() => emit({ requestId, chunk: { type: 'context_usage', contextTokens: null } }))
  assert(state.sessionRef.current.contextTokens === null, 'Compaction unknown state retained a stale count')
  assert(state.sessionRef.current.contextBreakdown === undefined, 'Unknown prompt state retained stale estimates')
  const emitModelEvent = (event: Extract<import('../../src/shared/ai-contracts').ChatStreamChunk, { type: 'session_event' }>['event'], id = requestId) => {
    flushSync(() => emit({ requestId: id, chunk: { type: 'session_event', event } }))
  }
  emitModelEvent({ type: 'assistant_end', failed: false, outputTokensPerSecond: 20 })
  assert(state.sessionRef.current.outputTokensPerSecond === 20, 'Average output rate did not arrive when the model call ended')
  emitModelEvent({ type: 'compaction_start' })
  emitModelEvent({ type: 'assistant_start' })
  emitModelEvent({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: 'partial thoughts' } })
  emitModelEvent({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'partial draft' } })
  emitModelEvent({ type: 'assistant_end', failed: true })
  assert(state.sessionRef.current.outputTokensPerSecond === undefined, 'Failed request retained an old output rate')
  const retry = { id: 'model-retry', role: 'model_retry', attempt: 1, maxAttempts: 2, status: 'running', timestamp: 1 } as const
  const currentRetry = () => state.sessionRef.current.messages.find(message => message.role === 'model_retry')
  emitModelEvent({ type: 'model_retry', message: retry })
  assert(currentRetry()?.attempt === 1 && currentRetry()?.maxAttempts === 2, 'Scheduled retry did not add a timeline card')
  const [, priorReply, compaction] = state.sessionRef.current.messages
  assert(state.sessionRef.current.messages.length === 4 && priorReply.role === 'assistant' && priorReply.content === 'one two'
    && compaction.role === 'thinking' && compaction.content === '正在整理会话上下文。', 'Retry did not isolate the failed output')
  emitModelEvent({ type: 'model_retry', message: { ...retry, attempt: 2 } }, 'stale')
  assert(currentRetry()?.attempt === 1, 'Stale request updated retry progress')
  emitModelEvent({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'successful draft' } })
  emitModelEvent({ type: 'assistant_end', failed: false, outputTokensPerSecond: 12.5 })
  emitModelEvent({ type: 'model_retry', message: { ...retry, status: 'success' } })
  assert(currentRetry()?.status === 'success', 'Recovered model did not settle the timeline card')
  const ending = { requestId, usage, status: 'completed' as const }
  flushSync(() => endings.forEach(callback => callback(ending)))
  endings.forEach(callback => callback(ending))
  await tick()
  assert(!stream.isStreaming, 'Completion left the send gate closed')
  assert(state.sessionRef.current.usage.usage.totalTokens === 20, 'Completion double-counted usage')
  assert(state.sessionRef.current.outputTokensPerSecond === 12.5, 'Completion dropped the latest output rate')
  assert(reads.length === 1, 'Completion reloaded more than once')
  let stoppingId: string
  flushSync(() => {
    state.setSession({ ...createEmptySession(), id: 'usage-stop', messages: session.messages })
    stoppingId = stream.beginRequest()!
  })
  const ten = usageReport(10, 0)
  const twenty = usageReport(20, 0)
  flushSync(() => {
    emit({ requestId: stoppingId, chunk: { type: 'usage', usage: ten } })
    emit({ requestId: stoppingId, chunk: { type: 'usage', usage: twenty } })
  })
  assert(stream.sessionTokenUsage.usage.totalTokens === 30, 'Live incremental usage were not accumulated')
  let releaseAbort!: () => void
  abortWait = new Promise(resolve => { releaseAbort = resolve })
  emitModelEvent({ type: 'model_retry', message: retry }, stoppingId!)
  const stopped = stream.stopRequest()
  assert(stream.isCurrentRequest(stoppingId!), 'Stopping detached request before final usage')
  abortUsage = usageReport(35, 0)
  flushSync(() => endings.forEach(callback => callback({ requestId: stoppingId, usage: abortUsage, status: 'stopped' })))
  releaseAbort(); await stopped; await tick()
  assert(state.sessionRef.current.usage.usage.totalTokens === 35, 'Stop omitted final cumulative usage')
  assert(state.sessionRef.current.usageTurns.length === 1, 'Stop counted final usage twice')
  assert(currentRetry()?.status === 'stopped', 'Stop left a live retry card')
  abortWait = undefined
  abortUsage = usageReport(40, 0)
  const savedUser = state.sessionRef.current.messages[0]
  assert(savedUser.role === 'user', 'User disappeared')
  assert(session.messages[0].role === 'user' && !Object.hasOwn(session.messages[0], 'runtimeEntries'), 'Runtime event mutated a previous session snapshot')

  let cancelledId: string
  flushSync(() => { cancelledId = stream.beginRequest()! })
  const staleChunkHandler = [...chunks][0]
  const staleEndHandler = [...endings][0]
  render('project-b')
  await tick()
  assert(aborted.includes(cancelledId), 'Switching projects did not abort the active request')
  assert(reads.at(-1)?.root === 'project-a', 'Cleanup loaded the old conversation from the new project')
  assert(chunks.size === 1 && endings.size === 1, 'Project switch leaked subscriptions')
  let nextRequest: string
  flushSync(() => {
    state.setSession({ ...session, id: 'second' })
    nextRequest = stream.beginRequest()!
  })
  staleChunkHandler({ requestId: cancelledId, chunk: contentChunk('old project') })
  staleEndHandler({ requestId: cancelledId, usage })
  assert(stream.isCurrentRequest(nextRequest), 'An old callback cancelled a newer request')
  assert(state.sessionRef.current.messages.length === 1, 'An old callback changed the new conversation')
  const newUser = state.sessionRef.current.messages[0]
  assert(newUser.role === 'user' && !Object.hasOwn(newUser, 'runtimeEntries'), 'Old project runtime history leaked into the new session')
  flushSync(() => { stream.finishRequest(nextRequest) })

  failSave = true
  let rejected = false
  try { await state.refreshSession(state.sessionRef.current) } catch { rejected = true }
  assert(rejected, 'A failed persistence result was reported as successful')
  failSave = false
  await state.refreshSession(state.sessionRef.current)
  assert(reads.at(-1)?.root === 'project-b', 'Native projection reload did not recover after a failure')

  const prepared = prepareUserTurn({ session: createEmptySession(), text: 'hello', images: [], context: '' }).session
  flushSync(() => state.setSession(prepared))
  let releaseTitle!: (result: Awaited<ReturnType<ElectronAPI['aiGenerateChatTitle']>>) => void
  titleWait = new Promise(resolve => { releaseTitle = resolve })
  const pendingTitle = state.startSession(prepared, { provider: 'fixture', model: 'fixture' })
  assert(state.sessionRef.current.title === 'hello', 'Pending generation must keep the immediate usable title')
  flushSync(() => state.setSession(current => ({ ...current, runStatus: 'completed' })))
  releaseTitle({ success: true, title: '问候' }); await pendingTitle; await tick()
  assert(state.sessionRef.current.title === '问候' && titleWrites.length === 1, 'A late title must survive main-turn completion')

  flushSync(() => state.setSession(prepared))
  titleWait = new Promise(resolve => { releaseTitle = resolve })
  const manualTitle = state.startSession(prepared, { provider: 'fixture', model: 'fixture' })
  flushSync(() => state.setSession(current => ({ ...current, title: '手动命名' })))
  releaseTitle({ success: true, title: '不应覆盖' }); await manualTitle
  assert(state.sessionRef.current.title === '手动命名' && titleWrites.length === 1, 'Background generation overwrote a manual title')

  flushSync(() => state.setSession(prepared))
  titleWait = new Promise(resolve => { releaseTitle = resolve })
  const switchedTitle = state.startSession(prepared, { provider: 'fixture', model: 'fixture' })
  render('project-c')
  releaseTitle({ success: true, title: '旧项目标题' }); await switchedTitle
  assert(titleWrites.length === 1, 'A stale title request wrote after switching projects')

  titleWait = Promise.reject(new Error('title failed'))
  flushSync(() => state.setSession(prepared))
  await state.startSession(prepared, { provider: 'fixture', model: 'fixture' })
  assert(state.sessionRef.current.title === 'hello' && titleWrites.length === 1, 'A failed title generation discarded the usable fallback')
  await tick()
  assert(document.querySelector('[role="alert"]')?.textContent === 'AI 标题生成失败，已使用消息摘要', 'Failed title generation did not display the fallback notification')
  assert(diagnostics.some(detail => detail.includes('AI 标题生成失败')), 'Failed title generation notification was not logged')
  titleWait = undefined
  const imageOnly = { ...prepared, title: '图片对话（1 张）', messages: [{ ...prepared.messages[0], content: '' }] }
  const beforeImage = titleCalls
  flushSync(() => state.setSession(imageOnly))
  await state.startSession(imageOnly, { provider: 'fixture', model: 'fixture' })
  assert(titleCalls === beforeImage, 'Image-only conversations made an empty title request')
  flushSync(() => root.unmount())
  assert(chunks.size === 0 && endings.size === 0, 'Unmount leaked subscriptions')
  const cards = createRoot(document.getElementById('root')!)
  const writePath = '/fiction/test.md'
  const toolMessage = { id: 'tool', role: 'tool' as const, toolName: 'write', toolCallId: 'write',
    input: { path: writePath, mode: 'overwrite', content: '<script>literal content</script>\n正文', explanation: 'untrusted explanation' }, status: 'running' as const, timestamp: 1 }
  const renderCard = (message: Parameters<typeof ToolMessage>[0]['message']) => flushSync(() => cards.render(<ToolMessage message={message} />))
  renderCard(toolMessage)
  const button = document.querySelector('button')!
  assert(button.getAttribute('aria-expanded') === 'false', 'Tool card should start collapsed')
  flushSync(() => button.click())
  assert(button.getAttribute('aria-expanded') === 'true' && button.textContent?.includes('运行中'), 'Expanded running card lacks pending state')
  const runningDetails = document.querySelector('.chat-tool-body')?.textContent
  assert(runningDetails?.includes(writePath) && !runningDetails.includes('正文'), 'Running card presented input as a completed result')
  renderCard({ ...toolMessage, status: 'success', displayDetails: JSON.stringify({ path: writePath, changed: true }) })
  assert(button.textContent?.includes('已完成') && document.querySelector('.chat-tool-body')?.textContent?.includes('正文'), 'Tool details did not update while expanded')
  assert(!document.querySelector('script') && !document.body.textContent?.includes('untrusted explanation'), 'Tool details rendered markup or model explanation')
  flushSync(() => button.click())
  assert(button.textContent?.includes(writePath) && !document.querySelector('.chat-tool-body'), 'Collapsing the card must keep its target and hide the result')
  const preview = '片段预览'.repeat(60)
  const tail = '超出预览的原文'
  renderCard({ ...toolMessage, toolName: 'read', input: { requests: [{ path: '/fiction/read.md' }] }, status: 'success', displayDetails: JSON.stringify({ items: [{ kind: 'file', path: '/fiction/read.md', text_preview: preview, text_preview_truncated: true }] }) })
  assert(!document.querySelector('.chat-tool-body'), 'Read contents must be collapsed by default')
  flushSync(() => button.click())
  const readDetails = document.querySelector('.chat-tool-body')
  assert(readDetails?.textContent?.includes('/fiction/read.md') && readDetails.textContent.includes('仅显示节选'), 'Current read details lost virtual path or preview status')
  assert(readDetails.textContent.includes(preview) && !readDetails.textContent.includes(tail), 'One expansion must show the bounded preview')
  renderCard({ ...toolMessage, toolName: 'search', input: { query: '确切搜索词' }, status: 'success', displayDetails: JSON.stringify({ hits: [], pagination: { total: 0 } }) })
  assert(document.body.textContent?.includes('确切搜索词'), 'Current search lost invocation keyword')
  const diagnostic = 'AI 回复失败：opencode API error (403): {"type":"FreeTierError","message":"OpenCode\'s free tier can only be used from within OpenCode"}\n附加诊断：' + 'long-diagnostic-'.repeat(80)
  flushSync(() => cards.render(<div style={{ width: 280 }}><ChatMessage message={{ id: 'error', role: 'error', message: diagnostic, timestamp: 1 }} onCopyMessage={() => {}} onRetryMessage={() => {}} onEditMessage={() => {}} /></div>))
  assert(document.getElementById('root')?.textContent === '', 'Historical diagnostics must not render inline in the chat')
  flushSync(() => cards.unmount())
  return 'Verified real React chat lifecycle: duplicate sends, batched chunks, retries, model output rate, usage, stale callbacks, titles, project changes, persistence failures and subscription cleanup.'
}
