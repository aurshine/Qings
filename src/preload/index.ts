// 预加载脚本：定义桥接接口
import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronAPI } from '../shared/electron-api';

/** Strip Electron's event object and pair every subscription with its own cleanup. */
function subscribe<T>(channel: string, callback: (data: T) => void) {
  const listener = (_event: Electron.IpcRendererEvent, data: T) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const electronAPI: ElectronAPI = {
  getChatGPTState: root => ipcRenderer.invoke('settings:chatGPTState', root),
  signInChatGPT: (root, accountId) => ipcRenderer.invoke('settings:chatGPTSignIn', root, accountId),
  cancelChatGPTSignIn: root => ipcRenderer.invoke('settings:chatGPTCancel', root),
  selectChatGPTAccount: (root, accountId) => ipcRenderer.invoke('settings:chatGPTSelect', root, accountId),
  signOutChatGPT: (root, accountId) => ipcRenderer.invoke('settings:chatGPTSignOut', root, accountId),
  openChatGPTUsage: root => ipcRenderer.invoke('settings:chatGPTUsage', root),
  showWindowWhenReady: () => ipcRenderer.invoke('app:showWhenReady'),
  reportError: (area, message) => ipcRenderer.invoke('app:reportError', area, message),
  getTurnChangeSummary: (id, projectRef) => ipcRenderer.invoke('ai:turnChangeSummary', projectRef, id),
  readTurnChangeFile: (id, path, projectRef, projection) => ipcRenderer.invoke('ai:turnChangeFile', projectRef, id, path, projection),
  revertTurnChanges: (id, projectRef, path) => ipcRenderer.invoke('ai:revertTurnChanges', projectRef, id, path),
  readManuscript: (path, rootPath, knownDigest?: string) => ipcRenderer.invoke('manuscript:read', path, rootPath, knownDigest),
  saveManuscript: (path, content, digest, rootPath) => ipcRenderer.invoke('manuscript:save', { path, content, digest, rootPath }),
  readAnnotations: root => ipcRenderer.invoke('manuscript:readAnnotations', root),
  saveAnnotations: (root, snapshot) => ipcRenderer.invoke('manuscript:saveAnnotations', root, snapshot),
  readManuscriptDraft: (path, rootPath) => ipcRenderer.invoke('manuscript:readDraft', path, rootPath),
  saveManuscriptDraft: (path, draft, rootPath) => ipcRenderer.invoke('manuscript:saveDraft', { path, draft, rootPath }),
  searchManuscripts: (query, projectRef, area) => ipcRenderer.invoke('manuscript:search', projectRef, query, area),
  getProjectWritingStatistics: (rootPath, paths) => ipcRenderer.invoke('manuscript:statistics', rootPath, paths),
  saveMarkdownAs: (content, projectRef, source) => ipcRenderer.invoke('manuscript:saveAs', content, projectRef, source),
  getAppUpdateState: () => ipcRenderer.invoke('app:updateState'),
  checkAppUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  downloadAppUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  requestAppUpdate: () => ipcRenderer.invoke('app:requestUpdate'),
  onAppUpdateState: callback => subscribe('app:updateStateChanged', callback),
  onCloseRequested: callback => subscribe('app:closeRequested', (reason: unknown) => callback(reason === 'update' ? 'update' : undefined)),
  hasRunningTasks: () => ipcRenderer.invoke('app:hasRunningTasks'),
  completeClose: reason => ipcRenderer.invoke('app:completeClose', reason),


  // FS APIs
  selectDirectory: () => ipcRenderer.invoke('fs:selectDirectory'),
  getDirectoryTree: (dirPath, projectRef) => ipcRenderer.invoke('fs:getDirectoryTree', projectRef, dirPath),
  listResourceDirectory: (path, projectRef) => ipcRenderer.invoke('fs:listResourceDirectory', projectRef, path),
  createFile: (dirPath, fileName, projectRef) => ipcRenderer.invoke('fs:createFile', projectRef, { dirPath, fileName }),
  createDirectory: (dirPath, folderName, projectRef) => ipcRenderer.invoke('fs:createDirectory', projectRef, { dirPath, folderName }),
  rename: (oldPath, newName, projectRef) => ipcRenderer.invoke('fs:rename', projectRef, { oldPath, newName }),
  delete: (itemPath, projectRef) => ipcRenderer.invoke('fs:delete', projectRef, itemPath),
  revealInExplorer: (itemPath, projectRef) => ipcRenderer.invoke('fs:revealInExplorer', projectRef, itemPath),
  duplicate: (itemPath, projectRef) => ipcRenderer.invoke('fs:duplicate', projectRef, itemPath),
  moveFile: (sourcePath, destDirPath, projectRef, destinationOrder) => ipcRenderer.invoke('fs:moveFile', projectRef, { sourcePath, destDirPath, destinationOrder }),
  setFileTreeOrder: (projectRef, parent, names) => ipcRenderer.invoke('fs:setFileTreeOrder', projectRef, parent, names),
  readProjectBackground: projectRef => ipcRenderer.invoke('project:readBackground', projectRef),
  writeProjectBackground: (data, projectRef) => ipcRenderer.invoke('project:writeBackground', projectRef, data),
  clearProjectBackground: projectRef => ipcRenderer.invoke('project:clearBackground', projectRef),

  // Settings / Secret operations
  getMemoryStatus: rootPath => ipcRenderer.invoke('settings:getMemoryStatus', rootPath),
  learnNow: rootPath => ipcRenderer.invoke('settings:learnNow', rootPath),
  getAISettings: rootPath => ipcRenderer.invoke('settings:getAISettings', rootPath),
  getModelCatalog: (rootPath, mode) => ipcRenderer.invoke('settings:getModelCatalog', rootPath, mode),
  getModelConfig: (rootPath, provider) => ipcRenderer.invoke('settings:getModelConfig', rootPath, provider),
  updateModelConfig: (rootPath, provider, config) => ipcRenderer.invoke('settings:updateModelConfig', rootPath, provider, config),
  saveAISettings: (rootPath, settings) => ipcRenderer.invoke('settings:saveAISettings', rootPath, settings),
  getProjectUIState: rootPath => ipcRenderer.invoke('settings:getProjectUIState', rootPath),
  patchProjectUIState: (rootPath, patch) => ipcRenderer.invoke('settings:patchProjectUIState', rootPath, patch),
  patchProjectEditorViewState: (rootPath, path, viewState) => ipcRenderer.invoke('settings:patchProjectEditorViewState', rootPath, path, viewState),
  getApiKey: (rootPath, endpoint) => ipcRenderer.invoke('settings:getApiKey', rootPath, endpoint),
  setApiKey: (rootPath, endpoint, key) => ipcRenderer.invoke('settings:setApiKey', rootPath, endpoint, key),
  deleteApiKey: (rootPath, endpoint) => ipcRenderer.invoke('settings:deleteApiKey', rootPath, endpoint),
  getTokenUsage: rootPath => ipcRenderer.invoke('settings:getTokenUsage', rootPath),

  // Project path tracking
  getLastProjectPath: () => ipcRenderer.invoke('project:getLastPath'),
  setCurrentProjectPath: (rootPath) => ipcRenderer.invoke('project:setCurrentPath', rootPath),
  releaseProject: projectRef => ipcRenderer.invoke('project:release', projectRef),
  getProjectName: (projectRef) => ipcRenderer.invoke('project:getName', projectRef),
  clearCacheData: (projectRef) => ipcRenderer.invoke('project:clearCacheData', projectRef),
  setProjectName: (projectName, projectRef) => ipcRenderer.invoke('project:setName', projectRef, projectName),
  editMemory: (projectRef, edits) => ipcRenderer.invoke('project:editMemory', projectRef, edits),
  readEditorDraft: (rootPath, key) => ipcRenderer.invoke('project:readEditorDraft', rootPath, key),
  saveEditorDraft: (rootPath, key, content) => ipcRenderer.invoke('project:saveEditorDraft', rootPath, key, content),


  // AI Chat API
  aiGenerateChatTitle: (params) => ipcRenderer.invoke('ai:generateChatTitle', params),
  aiChat: (params) => ipcRenderer.invoke('ai:chat', params),
  onAiChatStreamChunk: callback => subscribe('ai:chat-stream:chunk', callback),
  onAiChatStreamEnd: callback => subscribe('ai:chat-stream:end', callback),
  aiChatSteer: params => ipcRenderer.invoke('ai:chat:steer', params),
  aiChatAbort: (requestId) => ipcRenderer.invoke('ai:chat:abort', requestId),
  onMemoryError: callback => subscribe('ai:memory-error', callback),
  onAiResourceChanged: callback => subscribe('ai:resource-changed', callback),
  listManagedSkills: (projectRef) => ipcRenderer.invoke('skill:listManaged', projectRef),
  updateBundledSkills: (projectRef) => ipcRenderer.invoke('skill:updateBundled', projectRef),
  saveManagedSkill: (draft, mode, rootPath) => ipcRenderer.invoke('skill:saveManaged', draft, mode, rootPath),
  setManagedSkillEnabled: (name, enabled, projectRef) => ipcRenderer.invoke('skill:setEnabled', projectRef, name, enabled),
  deleteManagedSkill: (path, projectRef, expectedDigest) => ipcRenderer.invoke('skill:deleteManaged', projectRef, path, expectedDigest),
  readSkillDocument: (path, projectRef) => ipcRenderer.invoke('skill:readDocument', projectRef, path),
  skillStructureVersion: (path, projectRef) => ipcRenderer.invoke('skill:structureVersion', projectRef, path),
  // Chat persistence
  chatBranchSession: (rootPath, sessionId, branchPointId) => ipcRenderer.invoke('chat:branchSession', rootPath, sessionId, branchPointId),
  chatForkBranch: (rootPath, sessionId, userId) => ipcRenderer.invoke('chat:forkBranch', rootPath, sessionId, userId),
  chatSelectBranch: (rootPath, sessionId, branchId) => ipcRenderer.invoke('chat:selectBranch', rootPath, sessionId, branchId),
  chatSearchMessages: (rootPath, query) => ipcRenderer.invoke('chat:searchMessages', rootPath, query),
  chatListSessions: (rootPath) => ipcRenderer.invoke('chat:listSessions', rootPath),
  chatLoadSession: (rootPath, sessionId) => ipcRenderer.invoke('chat:loadSession', rootPath, sessionId),
  chatReadToolText: (rootPath, sessionId, toolCallId, index, offset, childCallId) => ipcRenderer.invoke('chat:readToolText', rootPath, sessionId, toolCallId, index, offset, childCallId),
  chatSaveAssets: (rootPath, sessionId, images) => ipcRenderer.invoke('chat:saveAssets', rootPath, sessionId, images),
  chatUpdateSessionTitle: (rootPath, sessionId, title) => ipcRenderer.invoke('chat:updateSessionTitle', rootPath, sessionId, title),
  chatDeleteSession: (rootPath, sessionId) => ipcRenderer.invoke('chat:deleteSession', rootPath, sessionId),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
