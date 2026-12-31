import type { AssetImageMime } from './image-limits'
import type { ContextUsage, UsageReport } from './ai-contracts'
import type { ProjectModelRef } from './model-catalog'

export interface ResourceDirectoryEntry {
  name: string
  path: string
  kind: 'directory' | 'file'
}

export interface FileNode {
  parentPath: string
  name: string
  path: string
  isDirectory: boolean
  children?: FileNode[]
}

export type TreeOperationResult = { success: true; path: string } | { success: false; error: string }

export interface MemoryEdit { path: string; digest: string | null; content: string | null; destination?: string }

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
  mimeType: AssetImageMime
  dataUrl: string
  size: number
}

export type ChatBodyPart = { type: 'text'; text: string } | { type: 'image_reference'; assetId: string }

export interface UserMessage {
  id: string
  role: 'user'
  steeringId?: string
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
  branchPointId?: string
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

export interface ChatSession extends ChatSessionMeta, ContextUsage {
  leafId: string | null
  nextImageNumber?: number
  outputTokensPerSecond?: number
  runStatus?: import('./ai-contracts').AgentRunStatus
  runPhase?: import('./ai-contracts').AgentRunPhase
  messages: ChatMessage[]
  usage: UsageReport
  usageTurns: Array<{ requestId: string; completedAt: number; usage: UsageReport }>
}
