import { Button, Input } from '../../components/ui/controls'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageSquare, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { ChatSessionMeta } from '../../global'
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import { showToast } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import PromptDialog from '../../components/PromptDialog'

interface ChatExplorerProps {
  rootPath: string | null
  activeSessionId: string
  onSelectSession: (sessionId: string) => void
  onNewSession: () => void
  onSessionDeleted: (sessionId: string) => void
  onSessionTitleUpdated: (sessionId: string, title: string) => void
}

function formatSessionTime(value: string) {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

export const ChatExplorer: React.FC<ChatExplorerProps> = ({ rootPath, activeSessionId, onSelectSession, onNewSession, onSessionDeleted, onSessionTitleUpdated }) => {
  const [sessions, setSessions] = useState<ChatSessionMeta[]>([])
  const [query, setQuery] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ChatSessionMeta | null>(null)
  const [renameTarget, setRenameTarget] = useState<ChatSessionMeta | null>(null)
  const context = useContextMenu<string>(rootPath)
  const menuTarget = sessions.find(item => item.id === context.menu?.target)

  const loadSessions = useCallback(async () => {
    if (!rootPath) {
      setSessions([])
      return
    }
    try {
      setSessions(await window.electronAPI.chatListSessions(rootPath))
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : '加载会话列表失败')
    }
  }, [rootPath])

  useEffect(() => { void loadSessions() }, [loadSessions])

  useEffect(() => {
    const handleUpdated = () => void loadSessions()
    window.addEventListener(CHAT_SESSIONS_UPDATED_EVENT, handleUpdated)
    return () => {
      window.removeEventListener(CHAT_SESSIONS_UPDATED_EVENT, handleUpdated)
    }
  }, [loadSessions])

  const visibleSessions = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return needle ? sessions.filter(session => session.title.toLocaleLowerCase().includes(needle)) : sessions
  }, [query, sessions])

  const handleSelect = (sessionId: string) => {
    onSelectSession(sessionId)
  }

  const handleNew = () => {
    onNewSession()
  }

  const handleDelete = async () => {
    if (!rootPath || !deleteTarget) return
    const deletedId = deleteTarget.id
    setDeleteTarget(null)
    try {
      await window.electronAPI.chatDeleteSession(rootPath, deletedId)
      const next = await window.electronAPI.chatListSessions(rootPath)
      setSessions(next)
      if (activeSessionId === deletedId) {
        onSessionDeleted(deletedId)
      }
      showToast('info', '会话已删除')
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : '删除会话失败')
    }
  }

  const handleRename = async (rawTitle: string) => {
    if (!rootPath || !renameTarget) return
    const title = rawTitle.trim()
    if (!title) return
    const sessionId = renameTarget.id
    try {
      const result = await window.electronAPI.chatUpdateSessionTitle(rootPath, sessionId, title)
      if (!result.success) throw new Error(result.error || '修改会话标题失败')
      setRenameTarget(null)
      await loadSessions()
      onSessionTitleUpdated(sessionId, title)
      showToast('info', '会话标题已修改')
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : '修改会话标题失败')
    }
  }

  if (!rootPath) return <div className="p-5 text-xs aw-text-muted">请先打开项目目录。</div>

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="aw-explorer-header">
        <div className="aw-explorer-heading">
          <h2>AI 对话</h2>
          <span className="aw-explorer-count">{sessions.length}</span>
        </div>
        <Button variant="primary" className="min-h-7 px-2.5 py-1 text-xs" onClick={handleNew}><Plus size={13} />新建</Button>
      </header>

      <div className="aw-explorer-search">
        <label className="aw-search-field">
          <Search size={13} className="aw-text-muted" />
          <Input className="min-w-0 flex-1 bg-transparent py-1.5 text-xs outline-none" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索历史会话" />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {visibleSessions.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center aw-text-muted"><MessageSquare size={28} /><span className="text-xs">{query ? '没有匹配的会话' : '开始一次新的创作对话'}</span></div>
        ) : visibleSessions.map(item => (
          <div key={item.id} className="group relative mb-1">
            <Button {...context.bind(item.id)} className="aw-list-item chat-session-item" aria-pressed={activeSessionId === item.id} onClick={() => handleSelect(item.id)}>
              <div className="truncate text-xs font-medium">{item.title}</div>
              <div className="mt-1.5 text-xs aw-text-muted">{formatSessionTime(item.createdAt)}</div>
            </Button>
          </div>
        ))}
      </div>

      <PromptDialog visible={Boolean(renameTarget)} title="修改会话标题" defaultValue={renameTarget?.title} placeholder={`最多 ${TITLE_MAX_LENGTH} 个字符`} maxLength={TITLE_MAX_LENGTH} onConfirm={value => void handleRename(value)} onCancel={() => setRenameTarget(null)} />
      <ConfirmDialog visible={Boolean(deleteTarget)} title="删除会话" message={`永久删除“${deleteTarget?.title ?? ''}”？此操作无法撤销。`} onConfirm={() => void handleDelete()} onCancel={() => setDeleteTarget(null)} />
      {context.menu && menuTarget && <ContextMenu key={context.menu.instanceId} {...context.menu} title={menuTarget.title} label="会话操作" onClose={context.close}>
        <Button onClick={() => setRenameTarget(menuTarget)}><Pencil size={15} />修改会话标题</Button>
        <div role="separator" className="aw-menu-separator" />
        <Button className="aw-menu-danger" onClick={() => setDeleteTarget(menuTarget)}><Trash2 size={15} />删除会话</Button>
      </ContextMenu>}
    </div>
  )
}
