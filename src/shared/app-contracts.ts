import type { ContextBreakdown, UsageReport } from './ai-contracts'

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

export interface PlotSketchSummary {
  id: string
  title: string
  type: string
  formatError?: string
  chainId: string
  path: string
  displayTitle: string
  excerpt: string
  contentRevision: string
  digest: string
}

export interface PlotSketch extends PlotSketchSummary { content: string }

export interface PlotSketchChain {
  id: string
  title: string
  sketchIds: string[]
  digest: string
}

export interface PlotSketchLibrary {
  sketches: PlotSketchSummary[]
  chains: PlotSketchChain[]
}

export type PlotSketchOrder = { chainOrder: string[] } | { chain: PlotSketchChain }

export type PlotSketchDelta = PlotSketchOrder | {
  sketches: PlotSketchSummary[]
  chains: PlotSketchChain[]
  deletedIds: string[]
  chainOrder?: string[]
}

export type PlotCommitReply = ({ success: true; status: 'committed' | 'unchanged'; delta: import('./project-ref').ProjectResourceSnapshot<PlotSketchDelta>; sketch?: PlotSketchSummary; chain?: PlotSketchChain })
  | { success: false; status: 'conflict' | 'invalid' | 'missing' | 'failed' | 'pending' | 'rolled_back'; operationId?: string; committedPaths: string[]; message: string }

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

interface UserMessage {
  id: string
  role: 'user'
  requestId?: string
  content: string
  resolvedContext?: string
  images?: ChatImageAttachment[]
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
  durationMs?: number
  timestamp: number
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
  | ErrorMessage

export interface ChatSessionMeta {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface ChatSession extends ChatSessionMeta {
  leafId: string | null
  /** Current native branch estimate; null means awaiting valid post-compaction usage. */
  contextTokens?: number | null
  contextBreakdown?: ContextBreakdown
  runStatus?: import('./ai-contracts').AgentRunStatus
  runPhase?: import('./ai-contracts').AgentRunPhase
  messages: ChatMessage[]
  usage: UsageReport
  usageTurns: Array<{ requestId: string; completedAt: number; usage: UsageReport }>
}
