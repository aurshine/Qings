import { requireOpenedProjectPath } from '../desktop/project-context'
import { branchChatSession, deleteChatSession, forkChatBranch, listChatSessions, loadChatSession, searchChatMessages, readChatToolText, saveChatAssets, selectChatBranch, setChatSessionTitle } from '../llm/conversation'
import { handleTrustedIpc } from '../desktop/window'
import { logInfo, logWarn, withProjectLogContext } from '../desktop/debug-log'

export function registerSessionHandlers(): void {
  const record = (area: string, context: Record<string, unknown>, success: boolean) => {
    if (success) logInfo(area, context)
    else logWarn(area, context)
  }
  const withSessionProject = <T>(projectRef: string, work: (projectRoot: string) => T): T => {
    const projectRoot = requireOpenedProjectPath(projectRef)
    return withProjectLogContext(projectRoot, () => work(projectRoot))
  }
  handleTrustedIpc('chat:branchSession', (_event, rootPath: string, sessionId: string, point: string) =>
    branchChatSession(requireOpenedProjectPath(rootPath), sessionId, point))
  handleTrustedIpc('chat:forkBranch', (_event, rootPath: string, sessionId: string, userId: string) => forkChatBranch(requireOpenedProjectPath(rootPath), sessionId, userId))
  handleTrustedIpc('chat:selectBranch', (_event, rootPath: string, sessionId: string, branchId: string) => selectChatBranch(requireOpenedProjectPath(rootPath), sessionId, branchId))
  // Each window has one search field. Clearing it also cancels a pending read.
  const searches = new WeakMap<Electron.WebContents, AbortController>()
  handleTrustedIpc('chat:searchMessages', async ({ sender }, rootPath: string, query: string) => {
    const root = requireOpenedProjectPath(rootPath)
    searches.get(sender)?.abort()
    if (!query.trim()) return []
    const current = new AbortController()
    searches.set(sender, current)
    try { return await searchChatMessages(root, query, current.signal) }
    finally { if (searches.get(sender) === current) searches.delete(sender) }
  })
  handleTrustedIpc('chat:listSessions', async (_event, rootPath: string) => listChatSessions(requireOpenedProjectPath(rootPath)))
  handleTrustedIpc('chat:loadSession', (_event, rootPath: string, sessionId: string) => loadChatSession(requireOpenedProjectPath(rootPath), sessionId))
  handleTrustedIpc('chat:readToolText', (_event, rootPath: string, sessionId: string, toolCallId: string, index: number, offset: number, childCallId?: string) =>
    readChatToolText(requireOpenedProjectPath(rootPath), sessionId, toolCallId, index, offset, childCallId))
  handleTrustedIpc('chat:saveAssets', async (_event, rootPath: string, sessionId: string, images: unknown) => withSessionProject(rootPath, async projectRoot => {
    const result = await saveChatAssets(projectRoot, sessionId, images)
    record('session.assets.save', { sessionId, count: Array.isArray(images) ? images.length : undefined, success: result.success, error: result.error }, result.success)
    return result
  }))
  handleTrustedIpc('chat:updateSessionTitle', async (_event, rootPath: string, sessionId: string, title: string) => withSessionProject(rootPath, async projectRoot => {
    const result = await setChatSessionTitle(projectRoot, sessionId, title)
    record('session.title.save', { sessionId, success: result.success }, result.success)
    return result
  }))
  handleTrustedIpc('chat:deleteSession', async (_event, rootPath: string, sessionId: string) => withSessionProject(rootPath, async projectRoot => {
    await deleteChatSession(projectRoot, sessionId)
    const result: { success: boolean; error?: string } = { success: true }
    record('session.delete', { sessionId, success: result.success, error: result.error }, result.success)
    return result
  }))
}
