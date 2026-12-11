import type { UserMessage } from '@earendil-works/pi-ai'
import path from 'path'
import { randomUUID } from 'node:crypto'
import { sha256Hex } from '../../desktop/content-hash'
import { logError } from '../../desktop/debug-log'
import type { SessionManager, Skill, ToolDefinition } from '@earendil-works/pi-coding-agent'
import type { TObject } from 'typebox'
import type { ChatSession, ModelRetryMessage } from '../../../shared/app-contracts'
import type { ChatStreamChunk, ChatTurnInput, AgentRunStatus, ContextBreakdown, UsageReport } from '../../../shared/ai-contracts'
import { openPiSession, deletePiSession } from '../../sessions/pi-session-store'
import { validateSessionTitle } from '../../sessions/chat-session-store'
import { resolveTurnInput, deleteChatImageAssets } from '../../sessions/chat-image-assets'
import { projectPiSession, readRecordedToolText } from '../../sessions/pi-session-projection'
import { indexChatImages, prepareChatImageReferences } from '../../sessions/chat-image-references'
import { parseSchema } from '../../../shared/pi-schema'
import { chatInputMetadataSchema, type InputMetadata } from '../../sessions/chat-input-schema'
import { assistantForDisplay, sessionEventForDisplay, sessionEventPhase, shouldPublishContextUsage, toolPresentation } from './stream-events'
import { contextPresentation, contextSystemFingerprint, projectContextUsage, recordContextBreakdown } from '../../sessions/pi-context-usage'
import { redactDiagnostic } from '../../../shared/diagnostic-text'
import type { ProjectModel } from '../models/model-resolver'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { runPiSession } from '../runtime/pi-agent-runtime'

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

  async start(requestId: string, input: ChatTurnInput, presentation?: Omit<InputMetadata, 'requestId'>, title?: string): Promise<UserMessage> {
    if (this.requestId) throw new Error('此会话正在运行')
    // Empty change sets are disposable; the native journal owns request identity.
    if (this.manager.getEntries().some(entry => entry.type === 'custom' && entry.customType === 'qings.input'
      && (entry.data as Partial<InputMetadata> | null)?.requestId === requestId)) throw new Error('请求已执行，不能重复运行')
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
      const prepared = prepareChatImageReferences(message, assetIds, metadata, indexChatImages(this.manager.getEntries()), visible)
      message = prepared.message
      imageLabels = prepared.imageLabels
    }
    const text = typeof message.content === 'string' ? message.content : message.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    // Pi expands Skill commands into model input; the UI keeps the author's command.
    if (text.startsWith('/skill:')) metadata.sourceText ??= text
    else if (!metadata.bodyParts && metadata.sourceText === text) delete metadata.sourceText
    if (!this.manager.getSessionName()) this.manager.appendSessionInfo(validateSessionTitle(title ?? '新会话'))
    this.manager.appendCustomEntry('qings.input', { ...metadata, requestId } satisfies InputMetadata)
    this.imageLabels = imageLabels
    this.requestId = requestId
    return message
  }

  async runTurn({ model, prompt, projectMemory, input, tools, createDelegation, signal, onChunk, onUsage }: ConversationRunOptions) {
    if (!this.requestId) throw new Error('会话未准备好执行本轮消息')
    onChunk?.({ type: 'phase', phase: 'reading' })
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
    const result = await runPiSession(model, prompt.text, input, tools, (event, runtime) => {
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
      onUsage: reportUsage,
      reasoningEffort: model.reasoningEffort,
      imageLabels: this.imageLabels,
      onRootPayload: countPromptTokens && ((payload, messages) => {
        const fingerprint = contextSystemFingerprint(messages)
        if (fingerprint) measurement = { fingerprint, count: Promise.resolve().then(() => countPromptTokens(payload)).catch(() => undefined) }
      }),
    })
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

  finish(status: AgentRunStatus, failureMessage?: string): void {
    try {
      if (this.requestId && status === 'failed' && failureMessage) this.manager.appendCustomEntry('qings.business_error', { requestId: this.requestId, message: redactDiagnostic(failureMessage) })
      if (this.requestId) this.manager.appendCustomEntry('qings.run', { requestId: this.requestId, status })
    } finally {
      this.requestId = undefined
      this.imageLabels = undefined
    }
  }

  private assertIdle(): void { if (this.requestId) throw new Error('请先停止当前生成') }

  async fork(userId: string): Promise<ChatSession> {
    this.assertIdle()
    const entry = this.manager.getEntry(userId)
    if (!entry || entry.type !== 'message' || entry.message.role !== 'user' || !this.manager.getBranch().some(item => item.id === userId)) throw new Error('未找到分支起点')
    let parent = entry.parentId ? this.manager.getEntry(entry.parentId) : undefined
    // The input metadata belongs to the replaced turn, not to its new sibling.
    while (parent && parent.type !== 'message') {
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
