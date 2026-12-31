import type { TObject } from 'typebox'
import {
  createAgentSession, resizeImage, DefaultResourceLoader, formatSkillsForPrompt, SessionManager, SettingsManager,
  type AgentSession, type ToolDefinition, type AgentSessionEvent, type Skill,
} from '@earendil-works/pi-coding-agent'
import type { UserMessage } from '@earendil-works/pi-ai'
import type { AgentMessage, AgentToolResult } from '@earendil-works/pi-agent-core'
import { installPiToolResultBoundary } from './pi-tool-result-boundary'
import { addTokenUsage, stageUsage } from '../../../shared/token-usage'
import type { AiChatParams, UsageReport } from '../../../shared/ai-contracts'
import { modelRetryPolicy } from '../models/model-retry'
import type { ProjectModel } from '../models/model-resolver'
import { CHATGPT_PROVIDER_ID } from '../../../shared/chatgpt'
import { chatGPTStreamIntent } from '../models/chatgpt-provider'
import { ProjectSkillResources } from '../registry/skill-registry'
import { escapePromptData, placeRootPromptSections, ROOT_PROMPT_SLOTS, withoutRetiredPromptSections } from '../prompt-composer'
import { chatImageLabel } from '../../../shared/chat-image-references'
import { describeToolArgs, logInfo, logError } from '../../desktop/debug-log'
import {
  COMPACTION_RESERVE_TOKENS, COMPACTION_RESERVE_WINDOW_RATIO,
  COMPACTION_KEEP_RECENT_TOKENS, COMPACTION_KEEP_RECENT_WINDOW_RATIO,
} from './constants'

interface PiSessionOptions {
  sessionId?: string
  onUsage?: (usage: UsageReport) => void
  usageStage?: string
  reasoningEffort?: AiChatParams['reasoning_effort']
  sessionManager?: SessionManager
  cwd?: string
  extraTools?: ToolDefinition<TObject>[]
  promptSkills?: Skill[]
  projectMemory?: string
  imageLabels?: string[]
  onSession?: (session: AgentSession) => void
  onRootPayload?: (payload: unknown, messages: readonly AgentMessage[]) => void
}

// Agent.steer receives a ready-to-use message, bypassing prompt image normalization.
export async function prepareSteeringMessage(input: UserMessage, labels: string[], model: ProjectModel['model'], cwd: string, canRead: boolean): Promise<UserMessage> {
  const blocks = typeof input.content === 'string' ? [{ type: 'text' as const, text: input.content }] : input.content
  if (labels.length && !model.input.includes('image')) throw new Error('当前模型不支持图片')
  const content: Exclude<UserMessage['content'], string> = []
  let index = 0
  for (const block of blocks) {
    if (block.type === 'text') {
      const text = block.text.startsWith('/skill:')
        ? await (await ProjectSkillResources.load(cwd, canRead)).expandSkillCommand(block.text) : block.text
      if (text) content.push({ type: 'text', text })
      continue
    }
    const image = await resizeImage(Buffer.from(block.data, 'base64'), block.mimeType, model.inputLimits?.images?.resize)
    if (!image) throw new Error('追加图片处理失败')
    content.push({ type: 'text', text: chatImageLabel(labels[index++]) }, { type: 'image', data: image.data, mimeType: image.mimeType })
  }
  if (!content.length) throw new Error('追加消息不能为空')
  return { ...input, content }
}

/** Pi AgentSession owns continuation, retry, cancellation and automatic compaction. */
export async function runPiSession(
  chatModel: ProjectModel, systemPrompt: string, input: UserMessage, tools: ToolDefinition<TObject>[],
  onEvent?: (event: AgentSessionEvent, session: AgentSession) => void, signal?: AbortSignal, options: PiSessionOptions = {},
): Promise<{ messages: AgentMessage[]; usage?: UsageReport; toolCallsExecuted: number }> {
  if (input?.role !== 'user') throw new Error('Pi 会话需要本轮用户输入')
  const content = typeof input.content === 'string' ? input.content : input.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
  const images = typeof input.content === 'string' ? [] : input.content.filter(block => block.type === 'image')
  const manager = options.sessionManager ?? SessionManager.inMemory(options.cwd)
  const cwd = options.cwd ?? manager.getCwd()
  const { runtime: modelRuntime, model } = chatModel
  const labels = options.imageLabels
  if (labels?.length && !model.input.includes('image')) throw new Error('当前模型不支持图片，请切换支持图片的模型')
  let imageInputError: Error | undefined
  let usage: UsageReport | undefined, toolCallsExecuted = 0
  const pendingUsage: Promise<void>[] = []
  // A turn stop aborts model scheduling. Admitted tools own a separate signal.
  const executionSignal = new AbortController().signal
  const admittedTools: ToolDefinition<TObject>[] = [...tools, ...options.extraTools ?? []].map(tool => ({ ...tool,
    execute: (id: string, args: Record<string, unknown>, _signal: AbortSignal | undefined, update: Parameters<typeof tool.execute>[3], context: Parameters<typeof tool.execute>[4]) => {
      signal?.throwIfAborted()
      toolCallsExecuted += 1
      // No await between the stop check and entering business execution.
      return tool.execute(id, args, executionSignal, update, context)
    },
  }))
  const report = (increment: UsageReport) => { usage = addTokenUsage(usage, increment); options.onUsage?.(increment) }

  const window = model.contextWindow
  const settings = SettingsManager.inMemory({
    compaction: {
      enabled: true,
      reserveTokens: Math.min(COMPACTION_RESERVE_TOKENS, Math.floor(window * COMPACTION_RESERVE_WINDOW_RATIO)),
      keepRecentTokens: Math.min(COMPACTION_KEEP_RECENT_TOKENS, Math.floor(window * COMPACTION_KEEP_RECENT_WINDOW_RATIO)),
    },
    retry: modelRetryPolicy(),
    cacheWarming: 'off',
  })
  const resources = options.promptSkills === undefined || content.startsWith('/skill:')
    ? await ProjectSkillResources.load(options.cwd ?? null, tools.some(tool => tool.name === 'read'))
    : undefined
  const isRootPrompt = options.projectMemory !== undefined
  const staticPrompt = isRootPrompt ? withoutRetiredPromptSections(systemPrompt) : systemPrompt
  // Pi treats an empty custom prompt as a request for its default coding assistant.
  const basePrompt = placeRootPromptSections(staticPrompt) || '你是 Qings，作者面向轻小说、动漫风格小说与剧本创作的辅助写作伙伴。理解人物与剧情后续写或优化，专项任务按 Skill 目录读取方法，遵守作者指定的范围和保存限制。按需查阅 /memory 中的创作经验，仅按作者明确要求编辑记忆，遵从只读和不保存要求。'
  const projectMemory = staticPrompt.includes(ROOT_PROMPT_SLOTS.memory)
    ? escapePromptData(options.projectMemory ?? '') : ''
  const loader = new DefaultResourceLoader({
    cwd, agentDir: cwd, settingsManager: settings,
    extensionFactories: [pi => {
      let initialInput = true
      if (labels?.length) pi.on('message_end', ({ message }) => {
        if (message.role !== 'user' || !initialInput) return
        initialInput = false
        if (typeof message.content === 'string') return
        const normalized = message.content.filter(block => block.type === 'image')
        const textBlocks = message.content.filter(block => block.type === 'text' && block.text.length > 0)
        if (normalized.length !== labels.length) {
          imageInputError = new Error(`图片处理失败，请检查本轮的图片（${labels.join('、')}）后重试`)
          return { message: { ...message, content: textBlocks } }
        }
        const content: Exclude<UserMessage['content'], string> = [...textBlocks]
        normalized.forEach((image, index) => content.push({ type: 'text', text: chatImageLabel(labels[index]) }, image))
        return { message: { ...message, content } }
      })
      pi.on('before_agent_start', event => {
        const { systemPromptOptions } = event
        systemPromptOptions.cwd = '/'
        if (!isRootPrompt) return

        if (projectMemory) systemPromptOptions.sections.project_memory = projectMemory
        const canReadSkills = systemPromptOptions.selectedTools.includes('read')
        const catalog = canReadSkills ? formatSkillsForPrompt(systemPromptOptions.skills).trim() : ''
        // Pi keeps structured sections in the journal. The root request follows the template slots.
        systemPromptOptions.forceSystemPrompt = placeRootPromptSections(staticPrompt, {
          skillCatalog: catalog ? `<skills>\n${catalog}\n</skills>` : '',
          memory: projectMemory ? `<project_memory>\n${projectMemory}\n</project_memory>` : '',
        }) || basePrompt
      })
    }],
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    systemPrompt: basePrompt,
    // Disable ambient discovery, then supply only approved project/bundled resources.
    skillsOverride: () => ({
      skills: options.promptSkills ?? resources?.getSessionSkills() ?? [],
      diagnostics: resources?.getSkillDiagnostics() ?? [],
    }),
  })
  await loader.reload()
  const { session } = await createAgentSession({
    cwd, agentDir: cwd, sessionManager: manager, modelRuntime, model,
    thinkingLevel: options.reasoningEffort ?? 'off',
    resourceLoader: loader, settingsManager: settings, customTools: admittedTools,
    tools: [...tools.map(tool => tool.name), ...options.extraTools?.map(tool => tool.name) ?? []],
  })
  // Preserve Pi's dispatch and request construction; observe every root/compaction request.
  const piStream = session.agent.streamFunction
  session.agent.streamFunction = async (requestModel, context, request) => {
    signal?.throwIfAborted()
    const root = request?.sessionId === manager.getSessionId()
    if (root && imageInputError) throw imageInputError
    if (root && labels?.length && !requestModel.input.includes('image')) throw new Error('当前模型不支持图片，请切换支持图片的模型')
    const startedAt = Date.now()
    logInfo('agent.model.start', { sessionId: options.sessionId, model: requestModel.id, stage: root ? 'root' : 'compaction' })
    const send = request?.fetch ?? chatModel.options.fetch
    const timing: { requestBytes?: number; sendMs?: number; headersMs?: number; firstEventMs?: number } = {}
    const response = await piStream(requestModel, context, {
      ...chatModel.options, ...request, env: {}, maxRetries: 0,
      onProviderStreamEvent: (event, transportModel) => {
        timing.firstEventMs ??= Date.now() - startedAt
        return request?.onProviderStreamEvent?.(event, transportModel)
      },
      ...(send && { fetch: async (input, init) => {
        timing.requestBytes = typeof init?.body === 'string' ? Buffer.byteLength(init.body) : undefined
        timing.sendMs = Date.now() - startedAt
        const result = await send(input, init)
        timing.headersMs = Date.now() - startedAt
        return result
      } }),
      sessionId: root ? options.sessionId ?? manager.getSessionId() : request?.sessionId,
      cacheRetention: root ? 'short' : 'none',
      ...(root && options.onRootPayload ? { onPayload: async (payload, transportModel) => {
        const outgoing = await request?.onPayload?.(payload, transportModel) ?? payload
        options.onRootPayload?.(outgoing, session.messages)
        return outgoing
      } } : {}),
      ...(requestModel.provider === CHATGPT_PROVIDER_ID ? { ...chatGPTStreamIntent(root ? options.reasoningEffort : undefined),
        ...(root ? { reasoning: options.reasoningEffort === 'off' ? undefined : options.reasoningEffort } : {}) } : {}),
      ...(root ? {} : { reasoning: undefined, toolChoice: 'none' as const }),
    })
    pendingUsage.push(response.result().then(message => {
      report(stageUsage(message.usage, root ? options.usageStage ?? 'conversation:root' : 'conversation:compaction'))
      logInfo('agent.model.end', { sessionId: options.sessionId, model: requestModel.id, stopReason: message.stopReason, ...timing, durationMs: Date.now() - startedAt })
    }))
    return response
  }
  const finishTurn = session.agent.finishTurn
  const abort = () => { void session.abort() }
  let restoreToolBoundary: (() => void) | undefined
  let unsubscribe: (() => void) | undefined
  try {
    restoreToolBoundary = installPiToolResultBoundary(session.agent, cwd)
    session.agent.finishTurn = async (...args) => signal?.aborted ? { action: 'end' } : (await finishTurn?.(...args)) ?? undefined
    options.onSession?.(session)
    unsubscribe = session.subscribe(event => {
      if (event.type === 'tool_execution_start') {
        logInfo('agent.tool.start', { sessionId: options.sessionId, tool: event.toolName, toolCallId: event.toolCallId, args: describeToolArgs(event.args as Record<string, unknown>) })
      }
      if (event.type === 'tool_execution_end') {
        if (event.result.usage) report(stageUsage(event.result.usage, 'conversation:tools'))
        const text = (event.result.content as AgentToolResult<unknown>['content']).filter(block => block.type === 'text').map(block => block.text).join('\n')
        if (event.isError) logError('agent.tool.end', new Error(text), { tool: event.toolName, toolCallId: event.toolCallId })
        else logInfo('agent.tool.end', { tool: event.toolName, toolCallId: event.toolCallId })
      }
      onEvent?.(event, session)
    })
    signal?.addEventListener('abort', abort, { once: true })
    signal?.throwIfAborted()
    const expanded = resources ? await resources.expandSkillCommand(content) : content
    await session.prompt(expanded, { images, expandPromptTemplates: true, source: 'rpc' })
    await session.waitForIdle()
    await Promise.all(pendingUsage)
    if (imageInputError) throw imageInputError
    const lastAssistant = session.messages.findLast(message => message.role === 'assistant')
    if (!signal?.aborted && (session.agent.state.errorMessage || lastAssistant?.role === 'assistant' && lastAssistant.stopReason === 'error')) {
      throw new Error(session.agent.state.errorMessage || (lastAssistant?.role === 'assistant' ? lastAssistant.errorMessage : undefined) || '')
    }
    return { messages: session.messages, usage, toolCallsExecuted }
  } finally {
    await Promise.allSettled(pendingUsage)
    session.agent.streamFunction = piStream
    session.agent.finishTurn = finishTurn
    restoreToolBoundary?.()
    signal?.removeEventListener('abort', abort)
    unsubscribe?.()
    session.dispose()
  }
}
