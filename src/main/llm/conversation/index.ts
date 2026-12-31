import type { ChatSteeringInput } from '../../../shared/ai-contracts'
import type { ChatSession } from '../../../shared/app-contracts'
import { forgetSessionMemory } from './background-memory'
import { ConversationSession } from './conversation-session'

export { abortChat, chat, hasRunningChats } from './chat-run'
export { releaseProjectConversations } from './conversation-session'
export { getMemoryStatus, learnNow, updateMemorySchedule, resumeBackgroundMemory, type MemoryCallbacks, cancelAllBackgroundMemory, cancelBackgroundMemory, waitForBackgroundMemory, scheduleBackgroundMemory } from './background-memory'
export { generateChatTitle } from './model-requests'
export { listChatSessions, searchChatMessages, saveChatAssets } from '../../sessions/chat-session-store'

export async function loadChatSession(root: string, sessionId: string): Promise<ChatSession | null> {
  return (await ConversationSession.open(root, sessionId)).load()
}

export async function readChatToolText(root: string, sessionId: string, toolCallId: string, index: number, offset: number, childCallId?: string) {
  return (await ConversationSession.open(root, sessionId)).readToolText(toolCallId, index, offset, childCallId)
}

export async function steerChat(root: string, params: ChatSteeringInput): Promise<void> {
  return (await ConversationSession.open(root, params.sessionId)).steer(params)
}

export async function branchChatSession(root: string, sessionId: string, point: string): Promise<ChatSession> {
  return (await ConversationSession.open(root, sessionId)).branchSession(point)
}

export async function forkChatBranch(root: string, sessionId: string, userId: string): Promise<ChatSession> {
  const result = await (await ConversationSession.open(root, sessionId)).fork(userId)
  await forgetSessionMemory(root, sessionId)
  return result
}

export async function selectChatBranch(root: string, sessionId: string, branchId: string): Promise<ChatSession> {
  const result = await (await ConversationSession.open(root, sessionId)).select(branchId)
  await forgetSessionMemory(root, sessionId)
  return result
}

export async function setChatSessionTitle(root: string, sessionId: string, title: string): Promise<{ success: boolean }> {
  return (await ConversationSession.open(root, sessionId)).setTitle(title)
}

export async function deleteChatSession(root: string, sessionId: string): Promise<void> {
  await (await ConversationSession.open(root, sessionId)).delete()
  await forgetSessionMemory(root, sessionId)
}
