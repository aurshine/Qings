import type { AssetImageMime } from './image-limits'
import type { ProjectRef } from './project-ref'
import type { ProjectModelRef, ReasoningEffort } from './model-catalog'
import type { ModelRetryMessage, SubagentStep } from './app-contracts'

interface ChatTextContent { type: 'text'; text: string }
type ChatStopReason = 'pending' | 'stop' | 'length' | 'toolUse' | 'error' | 'aborted' | 'deferred'
export interface RequestUsage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cacheWrite1h?: number
  reasoning?: number
  totalTokens: number
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number }
}

export const RESOURCE_SCOPES = ['workspace', 'plot', 'skills'] as const
export type ResourceScope = typeof RESOURCE_SCOPES[number]
export type ResourceAccess = 'none' | 'read' | 'write'

/** One author input; native history is owned exclusively by Pi. */
interface ChatImageAssetInput {
  type: 'image_asset'
  assetId: string
  mimeType: AssetImageMime
}
export interface ChatTurnInput { content: string | Array<ChatTextContent | ChatImageAssetInput> }

export interface SelectedTextMeta {
  text: string
  /** Absolute virtual path of the source resource. */
  sourcePath: string
  startOffset: number
  endOffset: number
  /** One-based starting line and covered line count in the selection-time source. */
  offset: number
  limit: number
  sequence: number
}

export type ResourceChangedPayload = import('./project-ref').ProjectResourceChange

/** Display totals are calculated only at presentation boundaries. */
export interface DisplayTokenTotals { prompt_tokens: number; completion_tokens: number; total_tokens: number }
export interface StageUsage { stage: string; usage: RequestUsage }
export interface UsageReport { usage: RequestUsage; stages: StageUsage[] }
export interface ContextBreakdown { systemPrompt: number; toolDefinitions: number; source: 'api' | 'estimate' }
export interface ContextUsage {
  contextTokens?: number | null
  contextBreakdown?: ContextBreakdown
  lastInputTokens?: number
  contextModel?: ProjectModelRef
}
export type AgentRunStatus = 'idle' | 'running' | 'completed' | 'incomplete' | 'failed' | 'stopped' | 'interrupted'
export type AgentRunPhase = 'preparing' | 'waiting_model' | 'thinking' | 'generating' | 'planning_tool' | 'reading' | 'modifying' | 'waiting_author' | 'finalizing' | 'stopping'

/** Display events produced by the conversation adapter. */
type ChatModelEvent =
  | { type: 'message_update'; assistantMessageEvent: { type: 'text_delta' | 'thinking_delta'; delta: string } }
  | { type: 'assistant_start' }
  | { type: 'assistant_end'; failed: boolean; outputTokensPerSecond?: number }
  | { type: 'model_retry'; message: ModelRetryMessage }
  | { type: 'tool_execution_start'; toolName: string; toolCallId: string; args: Record<string, unknown> }
  | { type: 'subagent_step'; toolCallId: string; step: SubagentStep }
  | { type: 'subagent_model'; toolCallId: string; model: ProjectModelRef }
  | { type: 'tool_execution_end'; toolCallId: string; isError: boolean; result: { content: ChatTextContent[]; details?: unknown; subagentModel?: ProjectModelRef; subagentSteps?: SubagentStep[] } }
  | { type: 'compaction_start' }
export type ChatStreamChunk =
  | { type: 'steering_delivered'; id: string }
  | { type: 'session_event'; event: ChatModelEvent; presentation?: { toolDisplayName?: string; toolDescription?: string } }
  | { type: 'usage'; usage: UsageReport }
  | ({ type: 'context_usage' } & ContextUsage)
  | { type: 'phase'; phase: AgentRunPhase }

export interface StreamErrorData {
  error: string
  message: string
}

export interface ChatInputMetadata {
  sourceText?: string
  resolvedContext?: string
  images?: Omit<import('./app-contracts').ChatImageAttachment, 'dataUrl'>[]
  bodyParts?: import('./app-contracts').ChatBodyPart[]
  attachedImageIds?: string[]
}

export interface ChatSteeringInput {
  projectPath: ProjectRef
  sessionId: string
  requestId: string
  id: string
  input: ChatTurnInput
  inputMetadata?: ChatInputMetadata
}

export interface AiChatParams {
  inputMetadata?: ChatInputMetadata
  sessionTitle?: string
  projectPath: ProjectRef
  userMessageId?: string
  sessionId?: string
  model: string
  provider: string
  input: ChatTurnInput
  reasoning_effort?: ReasoningEffort
  max_tokens?: number
  timeout?: number
  stream: boolean
  requestId?: string
  systemPromptName?: string
}

export interface GenerateChatTitleParams {
  projectPath: ProjectRef
  model: string
  provider: string
  userPrompt: string
  timeout?: number
}

export type GenerateChatTitleResult =
  | { success: true; title: string }
  | { success: false; error: { type: string; message: string } }

interface AiChatResponse {
  id: string
  message: ChatAssistantMessage | null
  usage?: UsageReport
  stopReason: ChatStopReason | undefined
}

export interface ChatAssistantMessage {
  role: 'assistant'
  content: Array<ChatTextContent | { type: 'thinking'; thinking: string } | {
    type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown>
  }>
  api: string
  provider: string
  model: string
  timestamp: number
  stopReason: ChatStopReason
  usage: RequestUsage
  responseId?: string
}

interface AiChatNonStreamResult {
  stream: false
  response: AiChatResponse | null
  error?: { type: string; message: string }
}

interface AiChatStreamResult {
  stream: true
  requestId: string
}

export type AiChatResult = AiChatNonStreamResult | AiChatStreamResult

export interface AiChatStreamEventData {
  requestId: string
  chunk: ChatStreamChunk | StreamErrorData
}

export interface AiChatStreamEndData {
  requestId: string
  usage?: UsageReport
  stopReason?: ChatStopReason
  status?: AgentRunStatus
}
