import type { TObject } from 'typebox'
import {
  createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager,
  type AgentSession, type ToolDefinition, type AgentSessionEvent, type Skill,
} from '@earendil-works/pi-coding-agent'
import type { UserMessage } from '@earendil-works/pi-ai'
import type { AgentMessage, AgentToolResult } from '@earendil-works/pi-agent-core'
import { installPiToolResultBoundary } from './pi-tool-result-boundary'
import { addTokenUsage, stageUsage } from '../../../shared/token-usage'
import type { AiChatParams, UsageReport } from '../../../shared/ai-contracts'
import type { ProjectModel } from '../models/model-resolver'
import { CHATGPT_PROVIDER_ID } from '../../../shared/chatgpt'
import { chatGPTStreamIntent } from '../models/chatgpt-provider'
import { ProjectSkillResources } from '../registry/skill-registry'
import { describeToolArgs, logInfo, logError } from '../../desktop/debug-log'
import {
  COMPACTION_RESERVE_TOKENS, COMPACTION_RESERVE_WINDOW_RATIO,
  COMPACTION_KEEP_RECENT_TOKENS, COMPACTION_KEEP_RECENT_WINDOW_RATIO,
  PI_MAX_RETRIES, PI_RETRY_BASE_DELAY_MS, PI_MAX_AGENT_DELAY_MS,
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
  onSession?: (session: AgentSession) => void
}

/** Pi AgentSession owns continuation, retry, cancellation and automatic compaction. */
export async function runPiSession(
  chatModel: ProjectModel, systemPrompt: string, input: UserMessage, tools: ToolDefinition<TObject>[],
  onEvent?: (event: AgentSessionEvent) => void, signal?: AbortSignal, options: PiSessionOptions = {},
): Promise<{ messages: AgentMessage[]; usage?: UsageReport; toolCallsExecuted: number }> {
  if (input?.role !== 'user') throw new Error('Pi 会话需要本轮用户输入')
  const content = typeof input.content === 'string' ? input.content : input.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
  const images = typeof input.content === 'string' ? [] : input.content.filter(block => block.type === 'image')
  const manager = options.sessionManager ?? SessionManager.inMemory(options.cwd)
  const cwd = options.cwd ?? manager.getCwd()
  const { runtime: modelRuntime, model } = chatModel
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
    retry: { enabled: true, maxRetries: PI_MAX_RETRIES, baseDelayMs: PI_RETRY_BASE_DELAY_MS, maxAgentDelayMs: PI_MAX_AGENT_DELAY_MS },
    cacheWarming: 'off',
  })
  const resources = options.promptSkills === undefined || content.startsWith('/skill:')
    ? await ProjectSkillResources.load(options.cwd ?? null, tools.some(tool => tool.name === 'read'))
    : undefined
  const loader = new DefaultResourceLoader({
    cwd, agentDir: cwd, settingsManager: settings,
    extensionFactories: [pi => { pi.on('before_agent_start', event => { event.systemPromptOptions.cwd = '/' }) }],
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    // Pi treats an empty custom prompt as a request for its default coding assistant.
    systemPrompt: systemPrompt.trim() ? systemPrompt : '你是 Qings，作者面向轻小说、动漫风格小说与剧本创作的辅助写作伙伴。理解人物与剧情后续写或优化，专项任务按 Skill 目录读取方法，遵守作者指定的范围和保存限制。记忆仅在作者明确要求时写入，已有记忆按任务需要读取。',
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
    const startedAt = Date.now()
    logInfo('agent.model.start', { sessionId: options.sessionId, model: requestModel.id, stage: root ? 'root' : 'compaction' })
    const response = await piStream(requestModel, context, {
      ...chatModel.options, ...request, env: {},
      sessionId: root ? options.sessionId ?? manager.getSessionId() : request?.sessionId,
      cacheRetention: root ? 'short' : 'none',
      ...(requestModel.provider === CHATGPT_PROVIDER_ID ? { ...chatGPTStreamIntent(root ? options.reasoningEffort : undefined),
        ...(root ? { reasoning: options.reasoningEffort === 'off' ? undefined : options.reasoningEffort } : {}) } : {}),
      ...(root ? {} : { reasoning: undefined, toolChoice: 'none' as const }),
    })
    pendingUsage.push(response.result().then(message => {
      report(stageUsage(message.usage, root ? options.usageStage ?? 'conversation:root' : 'conversation:compaction'))
      logInfo('agent.model.end', { sessionId: options.sessionId, model: requestModel.id, stopReason: message.stopReason, durationMs: Date.now() - startedAt })
    }))
    return response
  }
  const restoreToolBoundary = installPiToolResultBoundary(session.agent, cwd)
  const finishTurn = session.agent.finishTurn
  session.agent.finishTurn = async (...args) => signal?.aborted ? { action: 'end' } : (await finishTurn?.(...args)) ?? undefined
  options.onSession?.(session)
  const unsubscribe = session.subscribe(event => {
    if (event.type === 'tool_execution_start') {
      logInfo('agent.tool.start', { sessionId: options.sessionId, tool: event.toolName, toolCallId: event.toolCallId, args: describeToolArgs(event.args as Record<string, unknown>) })
    }
    if (event.type === 'tool_execution_end') {
      if (event.result.usage) report(stageUsage(event.result.usage, 'conversation:tools'))
      const text = (event.result.content as AgentToolResult<unknown>['content']).filter(block => block.type === 'text').map(block => block.text).join('\n')
      if (event.isError) logError('agent.tool.end', new Error(text), { tool: event.toolName, toolCallId: event.toolCallId })
      else logInfo('agent.tool.end', { tool: event.toolName, toolCallId: event.toolCallId })
    }
    onEvent?.(event)
  })
  const abort = () => { void session.abort() }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    signal?.throwIfAborted()
    const expanded = resources ? await resources.expandSkillCommand(content) : content
    await session.prompt(expanded, { images, expandPromptTemplates: true, source: 'rpc' })
    await session.waitForIdle()
    await Promise.all(pendingUsage)
    const lastAssistant = session.messages.findLast(message => message.role === 'assistant')
    if (!signal?.aborted && (session.agent.state.errorMessage || lastAssistant?.role === 'assistant' && lastAssistant.stopReason === 'error')) {
      throw new Error(session.agent.state.errorMessage || (lastAssistant?.role === 'assistant' ? lastAssistant.errorMessage : undefined) || '')
    }
    return { messages: session.messages, usage, toolCallsExecuted }
  } finally {
    await Promise.all(pendingUsage)
    session.agent.streamFunction = piStream
    session.agent.finishTurn = finishTurn
    restoreToolBoundary()
    signal?.removeEventListener('abort', abort); unsubscribe()
    if (!options.onSession) session.dispose()
  }
}
