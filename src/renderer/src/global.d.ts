import type { AISettingsState } from '../../shared/ai-settings'
import type { ElectronAPI } from '../../shared/electron-api'

export type {
  AiChatParams,
  ChatTurnInput,
  UsageReport as TokenUsage,
  SelectedTextMeta as SelectedTextContext,
} from '../../shared/ai-contracts'

export type {
  ChatImageAttachment,
  ChatMessage,
  ChatSession,
  ChatSessionMeta,
  FileNode,
  ManagedSkillDetail,
  PlotSketch,
  PlotSketchSummary,
  PlotSketchChain,
  PlotSketchLibrary,
  SkillManagerPayload,
  ThinkingMessage,
  ToolMessageUi,
} from '../../shared/app-contracts'

export interface AppSettingsState extends AISettingsState {
  themeId: string
}


declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
