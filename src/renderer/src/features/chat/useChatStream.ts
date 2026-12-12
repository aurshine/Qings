import { showError } from '../../utils/toastManager'
import { useCallback, useEffect, useRef, useState } from 'react'
import { addTokenUsage } from '../../../../shared/token-usage'
import type { TokenUsage } from '../../global'
import { applyChunk, cloneMessagesForUpdate, completeSessionTurn, genId } from './chat-state'
import type { useChatSession } from './useChatSession'
import { chatFailureMessage } from './chat-request'
import { registerChatStopper, trackChatOperation } from './chat-shutdown'

interface ActiveRequest {
  id: string
  accepted?: boolean
  usage?: TokenUsage
}

export function useChatStream(root: string | null, { session, sessionRef, setSession, refreshSession }: ReturnType<typeof useChatSession>) {
  const project = root ?? '@temporary'
  const [request, publishRequest] = useState<ActiveRequest | null>(null)
  const requestRef = useRef(request)
  const [isSettling, setSettling] = useState(false)
  const settlingRef = useRef(false)
  const endingOperation = useRef<Promise<void>>(Promise.resolve())
  const updateRequest = useCallback((next: ActiveRequest | null) => {
    requestRef.current = next
    publishRequest(next)
  }, [])
  const isCurrentRequest = useCallback((id: string) => requestRef.current?.id === id, [])
  const beginRequest = useCallback(() => {
    if (requestRef.current || settlingRef.current) return null
    const id = genId('chat')
    updateRequest({ id })
    setSession(previous => ({ ...previous, runStatus: 'running', runPhase: 'reading', outputTokensPerSecond: undefined }))
    return id
  }, [setSession, updateRequest])
  const finishRequest = useCallback((id?: string) => {
    const current = requestRef.current
    if (!current || (id !== undefined && current.id !== id)) return null
    updateRequest(null)
    return current
  }, [updateRequest])
  const adoptRequestId = useCallback((id: string, nextId: string) => {
    if (requestRef.current?.id === id) updateRequest({ ...requestRef.current, id: nextId, accepted: true })
  }, [updateRequest])
  const settleDisplay = useCallback(async (next: typeof session) => {
    settlingRef.current = true
    setSettling(true)
    try { await refreshSession(next) }
    finally { settlingRef.current = false; setSettling(false) }
  }, [refreshSession])
  const stopRequest = useCallback(async () => {
    const current = requestRef.current
    if (!current) { await endingOperation.current; return }
    setSession(previous => ({ ...previous, runPhase: 'stopping' }))
    const usage = await window.electronAPI.aiChatAbort(current.id)
    const stopped = finishRequest(current.id)
    if (stopped) {
      const next = completeSessionTurn(sessionRef.current, { requestId: current.id, usage: usage ?? stopped.usage, status: 'stopped' })
      setSession(next)
      endingOperation.current = trackChatOperation(project, settleDisplay(next))
    }
    await endingOperation.current
  }, [finishRequest, project, settleDisplay, sessionRef, setSession])
  useEffect(() => registerChatStopper(project, stopRequest), [project, stopRequest])

  useEffect(() => {
    const unsubscribeChunk = window.electronAPI.onAiChatStreamChunk(data => {
      const current = requestRef.current
      if (!current || current.id !== data.requestId) return
      const { chunk } = data
      if ('error' in chunk) showError(chatFailureMessage(chunk.message), chunk.message)
      if ('type' in chunk && chunk.type === 'usage') {
        updateRequest({ ...current, usage: addTokenUsage(current.usage, chunk.usage) })
        return
      }
      if ('type' in chunk && chunk.type === 'context_usage') {
        const { contextTokens, contextBreakdown, lastInputTokens, contextModel } = chunk
        setSession(previous => ({ ...previous, contextTokens, contextBreakdown, lastInputTokens, contextModel }))
        return
      }
      if ('type' in chunk && chunk.type === 'phase') {
        const { phase } = chunk
        setSession(previous => ({ ...previous, runPhase: previous.runPhase === 'stopping' ? 'stopping' : phase }))
        return
      }
      const event = 'type' in chunk && chunk.type === 'session_event' ? chunk.event : undefined
      setSession(previous => {
        const messages = cloneMessagesForUpdate(previous.messages)
        applyChunk(messages, chunk)
        return { ...previous, messages, outputTokensPerSecond: event?.type === 'assistant_end' ? event.outputTokensPerSecond : previous.outputTokensPerSecond }
      })
    })
    const unsubscribeEnd = window.electronAPI.onAiChatStreamEnd(data => {
      const current = finishRequest(data.requestId)
      if (!current) return
      const next = completeSessionTurn(sessionRef.current, { ...data, usage: data.usage ?? current.usage })
      setSession(next)
      endingOperation.current = trackChatOperation(project, refreshSession(next))
      void endingOperation.current.catch(error => showError('刷新会话失败', error))
    })
    return () => {
      unsubscribeChunk()
      unsubscribeEnd()
      const current = finishRequest()
      if (!current) return
      const previous = sessionRef.current
      void trackChatOperation(project, (async () => {
        const usage = await window.electronAPI.aiChatAbort(current.id)
        const next = completeSessionTurn(previous, { requestId: current.id, usage: usage ?? current.usage, status: 'stopped' })
        await refreshSession(next)
      })()).catch(error => console.error('[Chat] settle on close failed:', error))
    }
  }, [finishRequest, project, refreshSession, settleDisplay, sessionRef, setSession, updateRequest])

  return {
    isStreaming: request !== null || isSettling,
    isSubmitting: request !== null && !request.accepted,
    sessionTokenUsage: request?.usage ? addTokenUsage(session.usage, request.usage) : session.usage,
    beginRequest,
    finishRequest,
    isCurrentRequest,
    adoptRequestId,
    stopRequest,
  }
}
