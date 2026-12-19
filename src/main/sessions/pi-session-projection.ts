import type { ChatSearchHit } from '../../shared/chat-search'
import type { UserMessage } from '@earendil-works/pi-ai'
import type { SessionManager, SessionEntry, SessionTreeNode } from '@earendil-works/pi-coding-agent'
import type { ChatSession, ChatMessage, ChatImageAttachment, ChatToolTextPage, ModelRetryMessage } from '../../shared/app-contracts'
import { upsertModelRetryMessage } from '../../shared/chat-projection'
import { addTokenUsage, stageUsage, emptyUsage, modelOutputTokensPerSecond } from '../../shared/token-usage'
import type { UsageReport } from '../../shared/ai-contracts'
import { toolDisplayDetails, toolTextPage } from '../../shared/tool-display'
import { formatDiagnosticMessage, redactDiagnostic } from '../../shared/diagnostic-text'
import { loadChatImageAttachment } from './chat-image-assets'
import { indexChatImages, nextImageNumber } from './chat-image-references'
import type { InputMetadata } from './chat-input-schema'
import type { ToolResultDetails } from '../../shared/tool-result'

/** Read the exact recorded result on the active branch without consulting project files. */
export function readRecordedToolText(manager: SessionManager, toolCallId: string, index: number, offset: number, childCallId?: string): ChatToolTextPage | null {
  if (typeof toolCallId !== 'string' || !toolCallId.length || !Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(offset) || offset < 0) return null
  if (childCallId !== undefined && (typeof childCallId !== 'string' || !childCallId.length)) return null
  const entry = manager.getBranch().findLast(item => item.type === 'message' && item.message.role === 'toolResult'
    && item.message.toolCallId === toolCallId && (childCallId === undefined
      ? item.message.toolName === 'read' && !item.message.isError
      : item.message.toolName === 'subagent'))
  if (entry?.type !== 'message' || entry.message.role !== 'toolResult') return null
  const details = entry.message.details as ToolResultDetails | undefined
  let text: unknown
  if (childCallId !== undefined) {
    text = details?.subagent?.reads.find(read => read.toolCallId === childCallId)?.items[index]
  } else {
    const receipt = details?.receipt
    const item = receipt?.ok && receipt.tool_name === 'read' && Array.isArray(receipt.data?.items) ? receipt.data.items[index] : undefined
    if (item && typeof item.error !== 'string') text = item.text
  }
  return typeof text === 'string' && offset <= text.length ? toolTextPage(text, offset) : null
}

function userEntries(entries: SessionEntry[]) {
  return entries.filter(entry => entry.type === 'message' && entry.message.role === 'user')
}

type VersionPath = { leaf: SessionEntry; users: SessionEntry[] }

function indexMessageVersions(manager: SessionManager, all: SessionEntry[]) {
  const entryOrder = new Map(all.map((entry, index) => [entry.id, index]))
  const leaves: SessionEntry[] = []
  const pending: SessionTreeNode[] = [...manager.getTree()].reverse()
  while (pending.length) {
    const node = pending.pop()!
    if (!node.children.length) leaves.push(node.entry)
    pending.push(...[...node.children].reverse())
  }
  // Navigation and business entries do not create additional message versions.
  const paths = new Map<string, VersionPath>()
  for (const leaf of leaves) {
    const users = userEntries(manager.getBranch(leaf.id))
    const key = users.map(user => user.id).join('/')
    const previous = paths.get(key)
    if (!previous || entryOrder.get(leaf.id)! > entryOrder.get(previous.leaf.id)!) paths.set(key, { leaf, users })
  }
  return { entryOrder, paths }
}

function omittedAttempts(branch: SessionEntry[]) {
  return new Set(branch.flatMap(entry => entry.type === 'context_edit' && entry.replacement === null ? [entry.targetId] : []))
}

function userText(message: UserMessage, metadata?: InputMetadata) {
  return metadata?.sourceText ?? (typeof message.content === 'string' ? message.content
    : message.content.filter(block => block.type === 'text').map(block => block.text).join('\n'))
}

function assistantBlockId(entryId: string, index: number) {
  return entryId + '-' + index
}

export function collectBranchMatches(branch: SessionEntry[], sessionId: string, pattern: RegExp, hits: ChatSearchHit[]) {
  const match = (messageId: string, role: ChatSearchHit['role'], text: string) => {
    const found = pattern.exec(text)
    if (!found) return
    const start = Math.max(0, found.index - 16)
    const end = found.index + found[0].length + 32
    const excerpt = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
    hits.push({ sessionId, messageId, role, excerpt })
  }
  const omitted = omittedAttempts(branch)
  let metadata: InputMetadata | undefined
  for (const entry of branch) {
    if (entry.type === 'custom' && entry.customType === 'qings.input') metadata = entry.data as InputMetadata
    if (entry.type !== 'message') continue
    const message = entry.message
    if (message.role === 'user') {
      match(entry.id, 'user', userText(message, metadata))
      metadata = undefined
    } else if (message.role === 'assistant' && !(message.stopReason === 'error' && omitted.has(entry.id))) {
      message.content.forEach((block, index) => {
        if (block.type === 'text') match(assistantBlockId(entry.id, index), 'assistant', block.text)
      })
    }
  }
}

function projectBranchMessages(branch: SessionEntry[], root: string, id: string, running: boolean, imageNames: Map<string, string>): ChatMessage[] {
  const messages: ChatMessage[] = []
  let metadata: InputMetadata | undefined
  const tools = new Map<string, Extract<ChatMessage, { role: 'tool' }>>()
  // Pi marks attempts abandoned during recovery with a context omission.
  const omitted = omittedAttempts(branch)
  // Only the final assistant response of each user turn determines whether that turn presents a model failure.
  const terminalAssistants = new Set<string>()
  let terminalAssistant: SessionEntry | undefined
  for (const entry of branch) {
    if (entry.type !== 'message') continue
    if (entry.message.role === 'user') {
      if (terminalAssistant) terminalAssistants.add(terminalAssistant.id)
      terminalAssistant = undefined
    } else if (entry.message.role === 'assistant') terminalAssistant = entry
  }
  if (terminalAssistant) terminalAssistants.add(terminalAssistant.id)
  const currentInputIndex = branch.findLastIndex(entry => entry.type === 'custom' && entry.customType === 'qings.input')
  const currentAssistantId = terminalAssistant && branch.indexOf(terminalAssistant) > currentInputIndex ? terminalAssistant.id : undefined
  let modelErrorId: string | undefined
  for (const [index, entry] of branch.entries()) {
    if (entry.type === 'custom' && entry.customType === 'qings.input') { metadata = entry.data as InputMetadata; modelErrorId = undefined; continue }
    if (entry.type === 'custom' && entry.customType === 'qings.run') {
      const last = messages.at(-1)
      if (last?.role === 'assistant' && (entry.data as { status: string }).status === 'completed') last.branchPointId = entry.id
      continue
    }
    if (entry.type === 'custom' && entry.customType === 'qings.model_retry') {
      const retry = entry.data as ModelRetryMessage | undefined
      if (retry?.role === 'model_retry') {
        upsertModelRetryMessage(messages, retry.status === 'running' && (!running || index < currentInputIndex)
          ? { ...retry, status: 'interrupted' }
          : retry)
      }
      continue
    }
    if (entry.type === 'custom' && entry.customType === 'qings.business_error') {
      const data = entry.data as { message?: string }
      // The business record is the authoritative failure once the turn settles.
      const prior = messages.at(-1)
      if (prior?.role === 'error' && prior.id === modelErrorId) messages.pop()
      messages.push({ id: entry.id, role: 'error', message: redactDiagnostic(data.message || '本轮运行失败'), timestamp: Date.parse(entry.timestamp) })
      continue
    }
    if (entry.type !== 'message') continue
    const message = entry.message
    const timestamp = Date.parse(entry.timestamp)
    if (message.role === 'user') {
      const text = userText(message, metadata)
      const nativeImages = typeof message.content === 'string' ? [] : message.content.filter(block => block.type === 'image')
      // Pi may resize, transcode or omit prompt images. Upload identities and bytes
      // belong to the asset store, so never pair them with model images by index.
      const images = metadata?.images?.length
        ? metadata.images.map(image => {
          const named = { ...image, name: imageNames.get(image.assetId) ?? image.name }
          try { return loadChatImageAttachment(root, id, named) }
          catch { return { ...named, dataUrl: '' } }
        })
        : nativeImages.map((block, index) => ({
        id: entry.id + '-' + index,
        assetId: entry.id + '-' + index,
        name: 'image-' + (index + 1),
        originalName: '图片',
        mimeType: block.mimeType as ChatImageAttachment['mimeType'], size: Buffer.from(block.data, 'base64').length,
        dataUrl: 'data:' + block.mimeType + ';base64,' + block.data }))
      messages.push({ id: entry.id, role: 'user', content: text,
        requestId: metadata?.steeringId ? undefined : metadata?.requestId, steeringId: metadata?.steeringId, resolvedContext: metadata?.resolvedContext, timestamp,
        ...(metadata?.bodyParts ? { bodyParts: metadata.bodyParts, attachedImageIds: metadata.attachedImageIds } : {}),
        ...(images.length ? { images } : {}) })
      metadata = undefined
    } else if (message.role === 'assistant') {
      if (message.stopReason === 'error' && omitted.has(entry.id)) continue
      message.content.forEach((block, index) => {
        if (block.type === 'text' || block.type === 'thinking') messages.push({ id: assistantBlockId(entry.id, index),
          role: block.type === 'text' ? 'assistant' : 'thinking', content: block.type === 'text' ? block.text : block.thinking, timestamp, isStreaming: false })
        if (block.type === 'toolCall') {
          const tool: Extract<ChatMessage, { role: 'tool' }> = { id: entry.id + '-' + index, role: 'tool', toolName: block.name,
            toolCallId: block.id, input: structuredClone(block.arguments), status: running ? 'running' : 'error', error: running ? undefined : '执行中断，未收到工具回执', timestamp }
          tools.set(block.id, tool); messages.push(tool)
        }
      })
      if (!(running && entry.id === currentAssistantId) && message.stopReason === 'error' && terminalAssistants.has(entry.id)) {
        modelErrorId = entry.id + '-error'
        messages.push({ id: modelErrorId, role: 'error', message: formatDiagnosticMessage(message.errorMessage, 'AI 回复失败'), timestamp })
      }
    } else if (message.role === 'toolResult') {
      const tool = tools.get(message.toolCallId)
      if (tool) {
        tool.status = message.isError ? 'error' : 'success'
        tool.output = message.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
        tool.error = message.isError ? (message.details as { receipt?: { data?: string } })?.receipt?.data ?? tool.output : undefined
        tool.displayDetails = message.details === undefined ? undefined : JSON.stringify(toolDisplayDetails(message.details))
        if (message.toolName === 'subagent') {
          const trace = (message.details as ToolResultDetails | undefined)?.subagent
          tool.subagentModel = trace?.model
          tool.subagentSteps = trace?.steps
        }
      }
    }
  }
  return messages
}

function attachMessageVersions(messages: ChatMessage[], activeUsers: SessionEntry[], { entryOrder, paths }: ReturnType<typeof indexMessageVersions>): void {
  if (paths.size < 2) return
  for (const message of messages) {
    if (message.role !== 'user') continue
    const index = activeUsers.findIndex(user => user.id === message.id)
    const prefix = activeUsers.slice(0, index).map(user => user.id).join('/')
    const variants = new Map<string, VersionPath[]>()
    for (const candidate of paths.values()) {
      if (candidate.users.slice(0, index).map(user => user.id).join('/') !== prefix || !candidate.users[index]) continue
      const userId = candidate.users[index].id
      variants.set(userId, [...variants.get(userId) ?? [], candidate])
    }
    if (variants.size > 1) {
      const ids = [...variants.keys()]
      message.versions = { current: ids.indexOf(message.id) + 1, branchIds: [...variants.values()].map(candidates => {
        candidates.sort((a, b) => entryOrder.get(b.leaf.id)! - entryOrder.get(a.leaf.id)!)
        return candidates[0].leaf.id
      }) }
    }
  }
}

function projectSessionUsage(all: SessionEntry[]): UsageReport {
  let usage: UsageReport = { usage: emptyUsage(), stages: [] }
  for (const entry of all) {
    if (entry.type === 'message' && (entry.message.role === 'assistant' || entry.message.role === 'toolResult') && entry.message.usage) {
      usage = addTokenUsage(usage, stageUsage(entry.message.usage, entry.message.role === 'assistant' ? 'conversation:root' : 'conversation:tools'))
    } else if ((entry.type === 'compaction' || entry.type === 'branch_summary' || entry.type === 'usage') && entry.usage) {
      usage = addTokenUsage(usage, stageUsage(entry.usage, entry.type === 'usage' ? entry.kind : 'conversation:compaction'))
    }
  }
  return usage
}

function projectRunStatus(branch: SessionEntry[], activeUsers: SessionEntry[], running: boolean): ChatSession['runStatus'] {
  const lastAssistant = branch.findLast(entry => entry.type === 'message' && entry.message.role === 'assistant')
  const lastUser = activeUsers.at(-1)
  const lastInput = branch.findLast(entry => entry.type === 'custom' && entry.customType === 'qings.input')
  const businessError = branch.findLast(entry => entry.type === 'custom' && entry.customType === 'qings.business_error')
  const failedBusiness = businessError?.type === 'custom' && lastInput?.type === 'custom' &&
    (businessError.data as { requestId: string }).requestId === (lastInput.data as InputMetadata).requestId
  const stop = lastAssistant?.type === 'message' && lastAssistant.message.role === 'assistant' ? lastAssistant.message.stopReason : undefined
  const run = branch.findLast(entry => entry.type === 'custom' && entry.customType === 'qings.run')
  const lastMessage = branch.findLast(entry => entry.type === 'message')
  const runStatus = run?.type === 'custom' && lastInput?.type === 'custom' && (!lastMessage || branch.indexOf(run) > branch.indexOf(lastMessage)) && (run.data as { requestId: string }).requestId === (lastInput.data as InputMetadata).requestId
    ? (run.data as { status: ChatSession['runStatus'] }).status : undefined
  const status = running ? 'running' : runStatus ?? (failedBusiness ? 'failed'
    : lastUser && (!lastAssistant || branch.indexOf(lastUser) > branch.indexOf(lastAssistant)) ? 'interrupted'
    : stop === 'error' ? 'failed' : stop === 'aborted' ? 'stopped' : lastUser ? 'completed' : 'idle')
  return status
}

/** Read-only view of the native journal; no independent session state is stored. */
export function projectPiSession(manager: SessionManager, id: string, root: string, running = false): ChatSession | null {
  const all = manager.getEntries()
  if (!all.length) return null
  const branch = manager.getBranch()
  const activeUsers = userEntries(branch)
  const imageNames = indexChatImages(all)
  const messages = projectBranchMessages(branch, root, id, running, imageNames)
  if (branch.length < all.length) attachMessageVersions(messages, activeUsers, indexMessageVersions(manager, all))
  const latest = branch.findLast(entry => entry.type === 'message' && (entry.message.role === 'user' || entry.message.role === 'assistant'))
  const outputTokensPerSecond = latest?.type === 'message' && latest.message.role === 'assistant' ? modelOutputTokensPerSecond(latest.message) : undefined
  return { id, title: manager.getSessionName() ?? '新会话', createdAt: manager.getHeader()!.timestamp,
    updatedAt: all.at(-1)!.timestamp, leafId: manager.getLeafId(), nextImageNumber: nextImageNumber(imageNames),
    messages, runStatus: projectRunStatus(branch, activeUsers, running), outputTokensPerSecond, usage: projectSessionUsage(all), usageTurns: [] }
}
