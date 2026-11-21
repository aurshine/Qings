import type { ProjectRef, ProjectResourceSnapshot } from './project-ref'
import type { ManuscriptSnapshot, ManuscriptDraft, ManuscriptSearchResponse } from './manuscript'
import type { TokenUsageRecord } from './usage-statistics'
import type { AISettingsState } from './ai-settings'
import type { PersistedEditorViewState, ProjectUIState } from './project-ui-state'
import type { ProviderView } from './model-catalog'
import type {
  AiChatParams,
  UsageReport,
  AiChatResult,
  AiChatStreamEndData,
  AiChatStreamEventData,
  GenerateChatTitleParams,
  GenerateChatTitleResult,
  ResourceChangedPayload,
} from './ai-contracts'
import type {
  SkillManagerDraft,
  SkillDocument,
  SkillManagerPayload,
  ChatImageAttachment,
  ChatSession,
  ChatSessionMeta,
  FileNode,
  ResourceDirectoryEntry,
  PlotSketch,
  PlotSketchLibrary,
  PlotCommitReply,
  CreativeMemoryDocument,
} from './app-contracts'

type OperationResult = { success: boolean; error?: string; status?: 'committed' | 'unchanged' | 'conflict' | 'invalid' | 'missing' | 'failed' | 'pending'; operationId?: string; committedPaths?: string[] }
type PathOperationResult = OperationResult & { path?: string }

export interface ElectronAPI {
  getChatGPTState: (root: ProjectRef) => Promise<import('./chatgpt').ChatGPTStateView>
  signInChatGPT: (root: ProjectRef, accountId?: string) => Promise<import('./chatgpt').ChatGPTStateView>
  cancelChatGPTSignIn: (root: ProjectRef) => Promise<void>
  selectChatGPTAccount: (root: ProjectRef, accountId: string) => Promise<import('./chatgpt').ChatGPTStateView>
  signOutChatGPT: (root: ProjectRef, accountId: string) => Promise<{ state: import('./chatgpt').ChatGPTStateView; revoked: boolean }>
  openChatGPTUsage: (root: ProjectRef) => Promise<void>
  showWindowWhenReady: () => Promise<void>
  reportError: (area: string, message: string) => Promise<void>
  getTurnChangeSummary: (id: string, projectRef: ProjectRef) => Promise<import('./turn-changes').TurnChangeSummary | null>
  readTurnChangeFile: (id: string, path: string, projectRef: ProjectRef) => Promise<import('./turn-changes').TurnFileChange>
  readManuscript: (path: string, rootPath: ProjectRef) => Promise<ProjectResourceSnapshot<ManuscriptSnapshot>>
  saveManuscript: (path: string, content: string, digest: string, rootPath: ProjectRef) => Promise<ProjectResourceSnapshot<ManuscriptSnapshot>>
  getManuscriptSignature: (path: string, rootPath: ProjectRef) => Promise<string | null>
  readManuscriptDraft: (path: string, rootPath: ProjectRef | null) => Promise<ManuscriptDraft | null>
  saveManuscriptDraft: (path: string, draft: ManuscriptDraft | null, rootPath: ProjectRef | null) => Promise<string | null>
  searchManuscripts: (query: string, projectRef: ProjectRef) => Promise<ManuscriptSearchResponse>
  getProjectWritingStatistics: (rootPath: ProjectRef, paths?: string[]) => Promise<import('./manuscript').ProjectWritingStatistics>
  saveMarkdownAs: (content: string, projectRef: ProjectRef, source: string) => Promise<boolean>
  getAppUpdateState: () => Promise<import('./app-update').AppUpdateState>
  checkAppUpdate: () => Promise<import('./app-update').AppUpdateState>
  downloadAppUpdate: () => Promise<import('./app-update').AppUpdateState>
  requestAppUpdate: () => Promise<void>
  dismissAppUpdateNotice: () => Promise<import('./app-update').AppUpdateState>
  onAppUpdateState: (callback: (state: import('./app-update').AppUpdateState) => void) => () => void
  onCloseRequested: (callback: (reason?: 'update') => void) => () => void
  hasRunningTasks: () => Promise<boolean>
  completeClose: (reason?: 'update') => Promise<void>

  selectDirectory: () => Promise<string | null>
  getDirectoryTree: (dirPath: string, projectRef: ProjectRef) => Promise<FileNode[]>
  listResourceDirectory: (path: string, projectRef: ProjectRef) => Promise<ResourceDirectoryEntry[]>
  createFile: (dirPath: string, fileName: string, projectRef: ProjectRef) => Promise<PathOperationResult>
  createDirectory: (dirPath: string, folderName: string, projectRef: ProjectRef) => Promise<PathOperationResult>
  rename: (oldPath: string, newName: string, projectRef: ProjectRef) => Promise<PathOperationResult>
  delete: (itemPath: string, projectRef: ProjectRef) => Promise<OperationResult>
  revealInExplorer: (itemPath: string, projectRef: ProjectRef) => Promise<OperationResult>
  duplicate: (itemPath: string, projectRef: ProjectRef) => Promise<PathOperationResult>
  moveFile: (sourcePath: string, destDirPath: string, projectRef: ProjectRef) => Promise<PathOperationResult>
  setFileTreeOrder: (rootPath: ProjectRef, parentId: string, orderedIds: string[]) => Promise<OperationResult>
  readProjectBackground: (projectRef: ProjectRef) => Promise<string | null>
  writeProjectBackground: (data: string, projectRef: ProjectRef) => Promise<OperationResult>
  clearProjectBackground: (projectRef: ProjectRef) => Promise<OperationResult>
  getAISettings: (rootPath: ProjectRef) => Promise<AISettingsState>
  getModelCatalog: (rootPath: ProjectRef, mode: 'local' | 'refresh') => Promise<ProviderView[]>
  updateModelConfig: (rootPath: ProjectRef, provider: string, config: import('./model-configuration').ProviderConfiguration | null) => Promise<void>
  getModelConfig: (rootPath: ProjectRef, provider: string) => Promise<import('./model-configuration').ProviderConfiguration | null>
  saveAISettings: (rootPath: ProjectRef, settings: AISettingsState) => Promise<void>
  getProjectUIState: (rootPath: ProjectRef) => Promise<ProjectUIState>
  patchProjectUIState: (rootPath: ProjectRef, patch: ProjectUIState) => Promise<ProjectUIState>
  patchProjectEditorViewState: (rootPath: ProjectRef, path: string, viewState: PersistedEditorViewState | null) => Promise<ProjectUIState>
  getApiKey: (rootPath: ProjectRef | null, endpoint: string) => Promise<{ key: string; encrypted: boolean }>
  setApiKey: (rootPath: ProjectRef | null, endpoint: string, key: string) => Promise<{ ok: boolean; encrypted: boolean; error?: string }>
  deleteApiKey: (rootPath: ProjectRef | null, endpoint: string) => Promise<boolean>
  hasApiKey: (rootPath: ProjectRef | null, endpoint: string) => Promise<boolean>
  getTokenUsage: (rootPath: ProjectRef) => Promise<TokenUsageRecord[]>
  getLastProjectPath: () => Promise<string | null>
  setCurrentProjectPath: (rootPath: string) => Promise<ProjectRef | null>
  releaseProject: (projectRef: ProjectRef) => Promise<void>
  getProjectName: (projectRef: ProjectRef) => Promise<string>
  clearCacheData: (projectRef: ProjectRef) => Promise<{ removed: number; removedHistories: number }>
  setProjectName: (projectName: string, projectRef: ProjectRef) => Promise<string>
  listMemory: (projectRef: ProjectRef) => Promise<ProjectResourceSnapshot<{ items: import('./app-contracts').MemorySummary[] }>>
  editMemory: (projectRef: ProjectRef, edits: Array<{ path: string; digest: string | null; content: string | null; destination?: string }>) => Promise<unknown>
  readCreativeMemory: (projectRef: ProjectRef, path?: string) => Promise<ProjectResourceSnapshot<CreativeMemoryDocument>>
  saveCreativeMemory: (content: string, digest: string, rootPath: ProjectRef, path: string) => Promise<ProjectResourceSnapshot<CreativeMemoryDocument>>
  readEditorDraft: (rootPath: ProjectRef, key: string) => Promise<string | null>
  saveEditorDraft: (rootPath: ProjectRef, key: string, content: string | null) => Promise<void>
  plotSketchConfigureChains: (rootPath: ProjectRef, input: { orderedChainIds?: string[]; expectedDigest: string }) => Promise<PlotCommitReply>
  plotSketchRead: (rootPath: ProjectRef, id: string) => Promise<ProjectResourceSnapshot<PlotSketch>>
  plotSketchSearch: (rootPath: ProjectRef, input: { query: string; chainId?: string; type?: string }) => Promise<ProjectResourceSnapshot<{ ids: string[]; incomplete: string[] }>>
  plotSketchList: (rootPath: ProjectRef) => Promise<ProjectResourceSnapshot<PlotSketchLibrary>>
  plotSketchCreate: (rootPath: ProjectRef, input: { title: string; content: string; chainId: string; position?: number; type?: string; copyFrom?: string }) => Promise<PlotCommitReply>
  plotSketchUpdate: (rootPath: ProjectRef, input: { path: string; expectedDigest: string; title?: string; content?: string; type?: string }) => Promise<PlotCommitReply>
  plotSketchDelete: (rootPath: ProjectRef, input: { id: string; expectedDigest: string }) => Promise<PlotCommitReply>
  plotSketchCreateChain: (rootPath: ProjectRef, input: { title: string }) => Promise<PlotCommitReply>
  plotSketchRenameChain: (rootPath: ProjectRef, input: { id: string; title: string; expectedDigest: string }) => Promise<PlotCommitReply>
  plotSketchDeleteChain: (rootPath: ProjectRef, input: { id: string; expectedDigest: string }) => Promise<PlotCommitReply>
  plotSketchSetChainOrder: (rootPath: ProjectRef, input: { chainId: string; orderedSketchIds: string[]; expectedDigest: string }) => Promise<PlotCommitReply>
  aiGenerateChatTitle: (params: GenerateChatTitleParams) => Promise<GenerateChatTitleResult>
  aiChat: (params: AiChatParams) => Promise<AiChatResult>
  onAiChatStreamChunk: (callback: (data: AiChatStreamEventData) => void) => () => void
  onAiChatStreamEnd: (callback: (data: AiChatStreamEndData) => void) => () => void
  aiChatAbort: (requestId: string) => Promise<UsageReport | undefined>
  onAiResourceChanged: (callback: (payload: ResourceChangedPayload) => void) => () => void
  listManagedSkills: (projectRef: ProjectRef) => Promise<ProjectResourceSnapshot<SkillManagerPayload>>
  updateBundledSkills: (projectRef: ProjectRef) => Promise<void>
  saveManagedSkill: (draft: SkillManagerDraft, mode: 'create' | 'update', rootPath: ProjectRef) => Promise<SkillDocument>
  readSkillDocument: (path: string, projectRef: ProjectRef) => Promise<SkillDocument>
  skillStructureVersion: (path: string, projectRef: ProjectRef) => Promise<string>
  setManagedSkillEnabled: (name: string, enabled: boolean, projectRef: ProjectRef) => Promise<{ skillName: string; enabled: boolean }>
  deleteManagedSkill: (path: string, projectRef: ProjectRef, expectedDigest: string) => Promise<{ skillName: string }>
  chatForkBranch: (rootPath: ProjectRef, sessionId: string, userId: string) => Promise<ChatSession>
  chatSelectBranch: (rootPath: ProjectRef, sessionId: string, branchId: string) => Promise<ChatSession>
  chatListSessions: (rootPath: ProjectRef) => Promise<ChatSessionMeta[]>
  chatLoadSession: (rootPath: ProjectRef, sessionId: string) => Promise<ChatSession | null>
  chatSaveAssets: (rootPath: ProjectRef, sessionId: string, images: ChatImageAttachment[]) => Promise<OperationResult>
  chatUpdateSessionTitle: (rootPath: ProjectRef, sessionId: string, title: string) => Promise<OperationResult>
  chatDeleteSession: (rootPath: ProjectRef, sessionId: string) => Promise<OperationResult>
}
