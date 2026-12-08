import type { ContextBreakdown, UsageReport } from './ai-contracts'
import type { ProjectModelRef } from './model-catalog'

export interface ResourceDirectoryEntry {
  name: string
  path: string
  kind: 'directory' | 'file'
}

export interface FileNode {
  id: string
  parentId: string
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  children?: FileNode[]
}

export interface CreativeMemoryDocument {
  diagnostics?: string[]
  path: string
  exists: boolean
  content: string
  digest: string
}
export interface MemorySummary { path: string; name: string }

export interface SkillManagerDraft { path: string; content: string; expectedDigest?: string; description?: string }
export interface SkillDocument { path: string; content: string; digest: string; error?: string; description?: string }
export interface ManagedSkillDetail {
  name: string
  path: string
  description: string
  enabled: boolean
  valid: boolean
  error?: string
  references: Array<{ path: string; kind: 'file' | 'directory' }>
}

export interface SkillManagerPayload {
  skills: ManagedSkillDetail[]
  diagnostics?: Array<{ path: string; message: string }>
}

export interface ChatImageAttachment {
  id: string
  assetId: string
  name: string
  originalName: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  dataUrl: string
  size: number
}

export type ChatBodyPart = { type: 'text'; text: string } | { type: 'image_reference'; assetId: string }

interface UserMessage {
  id: string
  role: 'user'
  requestId?: string
  content: string
  resolvedContext?: string
  images?: ChatImageAttachment[]
  bodyParts?: ChatBodyPart[]
  attachedImageIds?: string[]
  timestamp: number
  versions?: { current: number; branchIds: string[] }
}

export interface ThinkingMessage {
  id: string
  role: 'thinking'
  content: string
  timestamp: number
  isStreaming?: boolean
}

interface AssistantMessage {
  id: string
  role: 'assistant'
  content: string
  timestamp: number
  isStreaming?: boolean
}

export interface ToolMessageUi {
  id: string
  role: 'tool'
  toolName: string
  toolDisplayName?: string
  toolDescription?: string
  toolCallId: string
  status: 'running' | 'success' | 'error'
  input: Record<string, unknown>
  output?: string
  error?: string
  displayDetails?: string
  subagentModel?: ProjectModelRef
  subagentSteps?: SubagentStep[]
  durationMs?: number
  timestamp: number
}

export interface ModelRetryMessage {
  id: string
  role: 'model_retry'
  attempt: number
  maxAttempts: number
  status: 'running' | 'success' | 'error' | 'stopped' | 'interrupted'
  timestamp: number
}

export type SubagentStep = Omit<ToolMessageUi, 'subagentModel' | 'subagentSteps'> | { role: 'assistant'; id: string; content: string }

export interface ChatToolTextPage {
  text: string
  nextOffset: number | null
}

interface ErrorMessage {
  id: string
  role: 'error'
  message: string
  timestamp: number
}

export type ChatMessage =
  | UserMessage
  | ThinkingMessage
  | AssistantMessage
  | ToolMessageUi
  | ModelRetryMessage
  | ErrorMessage

export interface ChatSessionMeta {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface ChatSession extends ChatSessionMeta {
  leafId: string | null
  nextImageNumber?: number
  /** Current native branch estimate; null means awaiting valid post-compaction usage. */
  contextTokens?: number | null
  contextBreakdown?: ContextBreakdown
  outputTokensPerSecond?: number
  runStatus?: import('./ai-contracts').AgentRunStatus
  runPhase?: import('./ai-contracts').AgentRunPhase
  messages: ChatMessage[]
  usage: UsageReport
  usageTurns: Array<{ requestId: string; completedAt: number; usage: UsageReport }>
}
