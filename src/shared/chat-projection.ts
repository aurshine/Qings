import type { ChatStreamChunk, StreamErrorData } from './ai-contracts'
import type { ChatMessage, ModelRetryMessage } from './app-contracts'
import { randomId } from './random-id'
const genId = () => randomId('message')
function appendContent(messages: ChatMessage[], role: 'assistant' | 'thinking', content: string) {
  const last = messages.at(-1)
  if (last?.role === role && last.isStreaming) last.content += content
  else messages.push({ id: genId(), role, content, timestamp: Date.now(), isStreaming: true })
}
function isStreamingOutput(message: ChatMessage | undefined): message is Extract<ChatMessage, { role: 'assistant' | 'thinking' }> {
  return (message?.role === 'assistant' || message?.role === 'thinking') && message.isStreaming === true
}
export function cloneMessagesForUpdate(messages: ChatMessage[]): ChatMessage[] { return messages.map(message => ({ ...message })) }

export function upsertModelRetryMessage(messages: ChatMessage[], retry: ModelRetryMessage) {
  const index = messages.findLastIndex(message => message.role === 'model_retry' && message.id === retry.id)
  if (index < 0) messages.push(retry)
  else messages[index] = retry
}

/** Apply a display event to the temporary conversation view. */
export function applyChunk(messages: ChatMessage[], chunk: ChatStreamChunk | StreamErrorData) {
  if ('error' in chunk) { messages.push({ id: genId(), role: 'error', message: chunk.message, timestamp: Date.now() }); return }
  if (chunk.type !== 'session_event') return
  const event = chunk.event
  if (event.type === 'model_retry') {
    if (event.message.status === 'running') {
      while (isStreamingOutput(messages.at(-1))) messages.pop()
    }
    upsertModelRetryMessage(messages, event.message)
  }
  if (event.type === 'assistant_start' || (event.type === 'assistant_end' && !event.failed)) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]
      if (!isStreamingOutput(message)) break
      message.isStreaming = false
    }
  }
  if (event.type === 'message_update') {
    const update = event.assistantMessageEvent
    if (update.type === 'text_delta') appendContent(messages, 'assistant', update.delta)
    if (update.type === 'thinking_delta') appendContent(messages, 'thinking', update.delta)
  }
  if (event.type === 'compaction_start') messages.push({
    id: genId(), role: 'thinking', content: '正在整理会话上下文。', timestamp: Date.now(), isStreaming: true,
  })
  if (event.type === 'tool_execution_start') messages.push({ id: genId(), role: 'tool', toolName: event.toolName,
    ...chunk.presentation, toolCallId: event.toolCallId, status: 'running', input: structuredClone(event.args), timestamp: Date.now() })
  if (event.type === 'subagent_step' || event.type === 'subagent_model') {
    const tool = messages.find(message => message.role === 'tool' && message.toolCallId === event.toolCallId)
    if (tool?.role === 'tool' && tool.status === 'running') {
      if (event.type === 'subagent_model') tool.subagentModel = event.model
      else {
        const steps = tool.subagentSteps ?? []
        const index = steps.findIndex(step => step.id === event.step.id)
        tool.subagentSteps = index < 0 ? [...steps, event.step] : steps.map((step, i) => i === index ? event.step : step)
      }
    }
  }
  if (event.type === 'tool_execution_end') {
    const tool = messages.find(message => message.role === 'tool' && message.toolCallId === event.toolCallId)
    if (tool?.role === 'tool') {
      tool.status = event.isError ? 'error' : 'success'
      tool.output = event.result.content.map(block => block.text).join('\n')
      tool.error = event.isError ? (event.result.details as { error?: string })?.error ?? tool.output : undefined
      tool.displayDetails = event.result.details === undefined ? undefined : JSON.stringify(event.result.details)
      tool.subagentModel = event.result.subagentModel
      tool.subagentSteps = event.result.subagentSteps
      tool.durationMs = Date.now() - tool.timestamp
    }
  }
}
