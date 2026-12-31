import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'
import type { AiChatParams, ChatSession } from '../../global'
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants'
import { createEmptySession } from './chat-state'
import { generateSessionTitle } from './chat-request'
import { showToast } from '../../utils/toastManager'

export function useChatSession(rootPath: string | null, initial?: ChatSession) {
  const [session, publishSession] = useState(initial ?? createEmptySession)
  const [titling, setTitling] = useState(false)
  const projectRef = useRef(rootPath)
  useEffect(() => {
    projectRef.current = rootPath
    return () => { projectRef.current = null }
  }, [rootPath])
  const sessionRef = useRef(session)
  const setSession = useCallback((update: SetStateAction<ChatSession>) => {
    const next = typeof update === 'function' ? update(sessionRef.current) : update
    sessionRef.current = next
    publishSession(next)
  }, [])

  const refreshSession = useCallback(async (next: ChatSession) => {
    if (!rootPath || !next.id) return
    const loaded = await window.electronAPI.chatLoadSession(rootPath, next.id)
    if (loaded && projectRef.current === rootPath) setSession(current => current.id === next.id && current.runStatus !== 'running' ? loaded : current)
    window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT, { detail: 'content' }))
  }, [rootPath, setSession])

  const startSession = useCallback(async (next: ChatSession, model: Pick<AiChatParams, 'provider' | 'model'>) => {
    if (!rootPath) return
    setTitling(true)
    try {
      const { title, failed } = await generateSessionTitle(rootPath, model, next)
      const current = sessionRef.current
      if (projectRef.current !== rootPath || current.id !== next.id || current.title !== next.title) return
      if (failed) showToast('error', 'AI 标题生成失败，已使用消息摘要')
      if (title === next.title) return
      const result = await window.electronAPI.chatUpdateSessionTitle(rootPath, next.id, title)
      if (!result.success) throw new Error(result.error || '保存会话标题失败')
      if (projectRef.current === rootPath) setSession(current => current.id === next.id && current.title === next.title ? { ...current, title } : current)
      window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT))
    } finally { setTitling(false) }
  }, [rootPath, setSession])

  return { titling, session, sessionRef, setSession, refreshSession, startSession }
}
