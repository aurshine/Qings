import type { UserMessage } from '@earendil-works/pi-ai'
import path from 'path'
import { randomUUID } from 'node:crypto'
import { sha256Hex } from '../../desktop/content-hash'
import { logError } from '../../desktop/debug-log'
import type { SessionManager, Skill, ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { TObject } from 'typebox'
import type { ChatSession, ModelRetryMessage } from '../../../shared/app-contracts'
import type { ChatSteeringInput, ChatStreamChunk, ChatTurnInput, AgentRunStatus, ContextBreakdown, UsageReport } from '../../../shared/ai-contracts'
import { openPiSession, deletePiSession } from '../../sessions/pi-session-store'
import { validateSessionTitle } from '../../sessions/chat-session-store'
import { TITLE_MAX_LENGTH } from '../../../shared/title-constants'
import { resolveTurnInput, copyChatImageAssets, deleteChatImageAssets } from '../../sessions/chat-image-assets'
import { projectPiSession, readRecordedToolText } from '../../sessions/pi-session-projection'
import { indexChatImages, prepareChatImageReferences } from '../../sessions/chat-image-references'
import { parseSchema } from '../../../shared/pi-schema'
import { chatInputMetadataSchema, type InputMetadata } from '../../sessions/chat-input-schema'
import { assistantForDisplay, sessionEventForDisplay, sessionEventPhase, shouldPublishContextUsage, toolPresentation } from './stream-events'
import { contextPresentation, contextSystemFingerprint, projectContextUsage, recordContextBreakdown } from '../../sessions/pi-context-usage'
import { redactDiagnostic } from '../../../shared/diagnostic-text'
import type { ProjectModel } from '../models/model-resolver'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { prepareSteeringMessage, runPiSession } from '../runtime/pi-agent-runtime'
import { memoryInputSize } from './background-memory'

const owners = new Map<string, ConversationSession>()

export function releaseProjectConversations(root: string): void {
  const projectRoot = path.resolve(root)
  for (const [key, owner] of owners) if (owner.root === projectRoot) owners.delete(key)
}

interface ConversationPrompt {
  text: string
  skills: Skill[]
}

interface ConversationRunOptions {
  model: ProjectModel
  prompt: ConversationPrompt
  projectMemory: string
  input: UserMessage
  tools: ToolDefinition<TObject>[]
  createDelegation?: (recordUsage: (usage: UsageReport, model: ProjectModelRef) => void) => ToolDefinition<TObject> | undefined
  signal?: AbortSignal
  onChunk?: (chunk: ChatStreamChunk) => void
  onUsage?: (usage: UsageReport, model?: ProjectModelRef) => void
}

/** Project binding and business metadata. Native messages/tree remain the sole history. */
export class ConversationSession {
  private requestId?: string
  private imageLabels?: string[]
  private enqueue?: (params: ChatSteeringInput) => Promise<void>
  private constructor(readonly root: string, readonly id: string, private readonly manager: SessionManager) {}

  static async open(root: string, id: string): Promise<ConversationSession> {
    const key = path.resolve(root) + '\0' + id
    let owner = owners.get(key)
    if (!owner) { owner = new ConversationSession(path.resolve(root), id, openPiSession(root, id)); owners.set(key, owner) }
    return owner
  }

  async load(): Promise<ChatSession | null> {
    const display = projectPiSession(this.manager, this.id, this.root, this.requestId !== undefined)
    if (!display) return null
    for (const message of display.messages) if (message.role === 'tool') Object.assign(message, toolPresentation(message.toolName))
    return Object.assign(display, await projectContextUsage(this.manager))
  }

  readToolText(toolCallId: string, index: number, offset: number, childCallId?: string) {
    return readRecordedToolText(this.manager, toolCallId, index, offset, childCallId)
  }

  async setTitle(rawTitle: string) {
    this.manager.appendSessionInfo(validateSessionTitle(rawTitle))
    return { success: true }
  }

  async resolvePrompt(build: () => Promise<ConversationPrompt>): Promise<ConversationPrompt> {
    // Search the full journal so a branch from before the first message shares the prompt.
    const entry = this.manager.getEntries().find(entry => entry.type === 'custom' && entry.customType === 'qings.system_prompt')
    if (entry?.type === 'custom') return entry.data as ConversationPrompt
    const prompt = await build()
    this.manager.appendCustomEntry('qings.system_prompt', prompt)
    return prompt
  }

  private prepareInput(input: ChatTurnInput, presentation?: ChatSteeringInput['inputMetadata'], pending: Iterable<InputMetadata> = []) {
    let message = resolveTurnInput(this.root, this.id, input)
    const metadata = parseSchema(chatInputMetadataSchema, presentation ?? {})
    const assetIds = typeof input.content === 'string' ? [] : input.content.flatMap(block => block.type === 'image_asset' ? [block.assetId] : [])
    if (!metadata.bodyParts && (assetIds.length || metadata.images?.length || metadata.attachedImageIds?.length)) throw new Error('缺少本轮图片的正文与附件信息')
    let imageLabels: string[] | undefined
    if (metadata.bodyParts) {
      const branch = this.manager.getBranch()
      const selection = branch.findLast(entry => entry.type === 'custom' && (entry.customType === 'qings.selection' || entry.customType === 'qings.input'))
      const forkSourceId = selection?.type === 'custom' && selection.customType === 'qings.selection'
        ? (selection.data as { forkSourceId?: string } | undefined)?.forkSourceId : undefined
      const visible = indexChatImages(forkSourceId ? this.manager.getBranch(forkSourceId) : branch)
      const known = indexChatImages(this.manager.getEntries())
      for (const item of pending) for (const image of item.images ?? []) known.set(image.assetId, image.name)
      const prepared = prepareChatImageReferences(message, assetIds, metadata, known, visible)
      message = prepared.message
      imageLabels = prepared.imageLabels
    }
    const text = typeof message.content === 'string' ? message.content : message.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    // Pi expands Skill commands into model input; the UI keeps the author's command.
    if (text.startsWith('/skill:')) metadata.sourceText ??= text
    else if (!metadata.bodyParts && metadata.sourceText === text) delete metadata.sourceText
    return { message, metadata, imageLabels }
  }

  async steer(params: ChatSteeringInput): Promise<void> {
    if (!this.enqueue || this.requestId !== params.requestId || this.id !== params.sessionId) throw new Error('当前任务已结束')
    if (typeof params.id !== 'string' || !params.id || params.id.length > 128) throw new Error('追加消息标识无效')
    await this.enqueue(params)
  }

  async start(requestId: string, input: ChatTurnInput, presentation?: ChatSteeringInput['inputMetadata'], title?: string): Promise<UserMessage> {
    if (this.requestId) throw new Error('此会话正在运行')
    // Empty change sets are disposable; the native journal owns request identity.
    if (this.manager.getEntries().some(entry => entry.type === 'custom' && entry.customType === 'qings.input'
      && (entry.data as Partial<InputMetadata> | null)?.requestId === requestId)) throw new Error('请求已执行，不能重复运行')
    const { message, metadata, imageLabels } = this.prepareInput(input, presentation)
    if (!this.manager.getSessionName()) this.manager.appendSessionInfo(validateSessionTitle(title ?? '新会话'))
    this.manager.appendCustomEntry('qings.input', { ...metadata, requestId } satisfies InputMetadata)
    this.imageLabels = imageLabels
    this.requestId = requestId
    return message
  }

  async runTurn({ model, prompt, projectMemory, input, tools, createDelegation, signal, onChunk, onUsage }: ConversationRunOptions) {
    if (!this.requestId) throw new Error('会话未准备好执行本轮消息')
    onChunk?.({ type: 'phase', phase: 'preparing' })
    const reportUsage = (usage: UsageReport, identity?: ProjectModelRef) => {
      onUsage?.(usage, identity)
      onChunk?.({ type: 'usage', usage })
    }
    const delegation = createDelegation?.((usage, identity) => {
      // The child process has no access to the parent's journal, including on failure or stop.
      for (const item of usage.stages) this.manager.appendUsage(item.stage, identity.provider, identity.model, item.usage)
      reportUsage(usage, identity)
    })
    let lastContext: { leafId: string | null; compacting: boolean } | undefined
    let measurement: { fingerprint: string; count: Promise<ContextBreakdown | undefined> } | undefined
    const countPromptTokens = model.countPromptTokens
    let retry: ModelRetryMessage | undefined
    const publishRetry = (message: ModelRetryMessage) => {
      this.manager.appendCustomEntry('qings.model_retry', message)
      onChunk?.({ type: 'session_event', event: { type: 'model_retry', message } })
    }
    const requestId = this.requestId
    const pending = new Map<UserMessage, InputMetadata>()
    let send: ((message: UserMessage) => void) | undefined
    let accepting = true
    const enqueue = async (params: ChatSteeringInput) => {
      if (!accepting || signal?.aborted) throw new Error('当前任务已结束')
      const prepared = this.prepareInput(params.input, params.inputMetadata, pending.values())
      const message = await prepareSteeringMessage(prepared.message, prepared.imageLabels ?? [], model.model, this.root, tools.some(tool => tool.name === 'read'))
      if (!accepting || signal?.aborted || this.enqueue !== enqueue) throw new Error('当前任务已结束')
      pending.set(message, { ...prepared.metadata, requestId, steeringId: params.id })
      send?.(message)
    }
    this.enqueue = enqueue
    const result = await runPiSession(model, prompt.text, input, tools, (event, runtime) => {
      // Pi emits message_end just before journaling the exact queued object.
      if (event.type === 'message_end' && event.message.role === 'user') {
        const metadata = pending.get(event.message)
        if (metadata) {
          pending.delete(event.message)
          this.manager.appendCustomEntry('qings.input', metadata)
          onChunk?.({ type: 'steering_delivered', id: metadata.steeringId! })
        }
      }
      if (event.type === 'agent_end') accepting = event.willRetry
      if (event.type === 'auto_retry_start') {
        retry = { id: retry?.id ?? randomUUID(), timestamp: retry?.timestamp ?? Date.now(), role: 'model_retry',
          attempt: event.attempt, maxAttempts: event.maxAttempts, status: 'running' }
        publishRetry(retry)
        return
      }
      if (event.type === 'auto_retry_end' && retry) {
        publishRetry({ ...retry, status: signal?.aborted ? 'stopped' : event.success ? 'success' : 'error' })
        retry = undefined
        return
      }
      if (!onChunk) return
      const phase = sessionEventPhase(event)
      if (phase) onChunk({ type: 'phase', phase })
      const chunk = sessionEventForDisplay(event)
      if (chunk) onChunk(chunk)
      if (!shouldPublishContextUsage(event)) return
      const leafId = this.manager.getLeafId()
      const compacting = event.type === 'compaction_start'
      if (lastContext?.leafId === leafId && lastContext.compacting === compacting) return
      lastContext = { leafId, compacting }
      onChunk({ type: 'context_usage', contextTokens: compacting ? null : runtime.getContextUsage()?.tokens ?? null,
        ...contextPresentation(this.manager, runtime.messages) })
    }, signal, {
      sessionId: this.cacheId(), sessionManager: this.manager, cwd: this.root,
      promptSkills: prompt.skills, projectMemory,
      extraTools: delegation ? [delegation] : [],
      onSession: session => {
        session.agent.steeringMode = 'all'
        send = message => session.agent.steer(message)
        for (const message of pending.keys()) send(message)
      },
      onUsage: reportUsage,
      reasoningEffort: model.reasoningEffort,
      imageLabels: this.imageLabels,
      onRootPayload: countPromptTokens && ((payload, messages) => {
        const fingerprint = contextSystemFingerprint(messages)
        if (fingerprint) measurement = { fingerprint, count: Promise.resolve().then(() => countPromptTokens(payload)).catch(() => undefined) }
      }),
    }).finally(() => { this.enqueue = undefined })
    const assistant = result.messages.findLast(message => message.role === 'assistant')
    if (measurement && assistant?.role === 'assistant' && !signal?.aborted) {
      const waiting = new AbortController()
      const stopped = new Promise<undefined>(resolve => signal?.addEventListener('abort', () => resolve(undefined), { once: true, signal: waiting.signal }))
      try {
        const breakdown = await Promise.race([measurement.count, stopped])
        if (breakdown && !signal?.aborted && recordContextBreakdown(this.manager, { fingerprint: measurement.fingerprint,
          model: { provider: model.model.provider, model: model.model.id }, breakdown })) {
          onChunk?.({ type: 'context_usage', ...await projectContextUsage(this.manager) })
        }
      } catch (error) {
        logError('agent.context-count.record', error, { sessionId: this.id })
      } finally {
        waiting.abort()
      }
    }
    return { assistant: assistant && assistantForDisplay(assistant), toolCallsExecuted: result.toolCallsExecuted }
  }

  memoryInputSize(requestId: string) {
    return memoryInputSize(this.root, this.manager, requestId)
  }

  finish(status: AgentRunStatus, failureMessage?: string, allowMemory = false): void {
    try {
      if (this.requestId && status === 'failed' && failureMessage) this.manager.appendCustomEntry('qings.business_error', { requestId: this.requestId, message: redactDiagnostic(failureMessage) })
      if (this.requestId) this.manager.appendCustomEntry('qings.run', { requestId: this.requestId, status, ...(allowMemory ? { memoryContext: true } : {}) })
    } finally {
      this.requestId = undefined
      this.imageLabels = undefined
    }
  }

  private assertIdle(): void { if (this.requestId) throw new Error('请先停止当前生成') }

  async branchSession(point: string): Promise<ChatSession> {
    const entry = this.manager.getBranch().find(item => item.id === point)
    if (entry?.type !== 'custom' || entry.customType !== 'qings.run' || (entry.data as { status: string }).status !== 'completed') {
      throw new Error('未找到已完成的回复')
    }
    // createBranchedSession replaces the manager's identity. Keep the live owner untouched.
    const copy = openPiSession(this.root, this.id)
    const title = Array.from('分支 · ' + (this.manager.getSessionName() ?? '新会话')).slice(0, TITLE_MAX_LENGTH).join('').trim()
    const prompt = copy.getEntries().find(item => item.type === 'custom' && item.customType === 'qings.system_prompt')
    try {
      copy.createBranchedSession(point)
      const path = copy.getBranch()
      const assets = path.flatMap(item => item.type === 'custom' && item.customType === 'qings.input'
        ? (item.data as InputMetadata).images ?? [] : [])
      copyChatImageAssets(this.root, this.id, copy.getSessionId(), [...new Map(assets.map(image => [image.assetId, image])).values()])
      if (prompt?.type === 'custom' && !copy.getEntry(prompt.id)) copy.appendCustomEntry(prompt.customType, prompt.data)
      copy.appendSessionInfo(title)
      const owner = await ConversationSession.open(this.root, copy.getSessionId())
      const result = await owner.load()
      if (!result) throw new Error('分支会话加载失败')
      return result
    } catch (error) {
      const id = copy.getSessionId()
      if (id !== this.id) {
        owners.delete(this.root + '\0' + id)
        deletePiSession(this.root, id)
        await deleteChatImageAssets(this.root, id)
      }
      throw error
    }
  }

  async fork(userId: string): Promise<ChatSession> {
    this.assertIdle()
    const entry = this.manager.getEntry(userId)
    if (!entry || entry.type !== 'message' || entry.message.role !== 'user' || !this.manager.getBranch().some(item => item.id === userId)) throw new Error('未找到分支起点')
    let parent = entry.parentId ? this.manager.getEntry(entry.parentId) : undefined
    // The input metadata belongs to the replaced turn, not to its new sibling.
    // Pi can insert a system message between qings.input and the native user.
    while (parent && (parent.type !== 'message' || parent.message.role === 'system')) {
      if (parent.type === 'custom' && parent.customType === 'qings.input') { parent = parent.parentId ? this.manager.getEntry(parent.parentId) : undefined; break }
      parent = parent.parentId ? this.manager.getEntry(parent.parentId) : undefined
    }
    if (parent) this.manager.branch(parent.id)
    else this.manager.resetLeaf()
    this.manager.appendCustomEntry('qings.selection', { leafId: parent?.id ?? null, selectedAt: Date.now(), forkSourceId: userId })
    return (await this.load())!
  }

  async select(id: string): Promise<ChatSession> {
    this.assertIdle()
    if (!this.manager.getEntry(id)) throw new Error('会话分支不存在')
    this.manager.branch(id)
    this.manager.appendCustomEntry('qings.selection', { leafId: id, selectedAt: Date.now() })
    return (await this.load())!
  }

  private cacheId(): string { return sha256Hex(this.root + '\0' + this.manager.getSessionId()) }
  async delete(): Promise<void> {
    this.assertIdle()
    await deleteChatImageAssets(this.root, this.id)
    deletePiSession(this.root, this.id)
    owners.delete(this.root + '\0' + this.id)
  }
}
