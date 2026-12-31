import { Button, Input } from '../../components/ui/controls'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import React, { useEffect, useMemo, useState } from 'react'
import { MessageSquare, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { ChatSessionMeta } from '../../global'
import { chatSearchPattern, type ChatSearchHit } from '../../../../shared/chat-search'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import { showError, showToast } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import PromptDialog from '../../components/PromptDialog'
import { useChatSessionList } from './useChatSessionList'

interface ChatExplorerProps {
  rootPath: string | null
  activeSessionId: string
  running?: ChatSessionMeta[]
  onSelectSession: (sessionId: string, messageId?: string) => void
  onNewSession: () => void
  onSessionDeleted: (sessionId: string) => void
  onSessionTitleUpdated: (sessionId: string, title: string) => void
}

function highlight(text: string, pattern: RegExp | null) {
  if (!pattern) return text
  return text.split(pattern).map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part)
}

function formatSessionTime(value: string) {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

export const ChatExplorer: React.FC<ChatExplorerProps> = ({ rootPath, activeSessionId, running, onSelectSession, onNewSession, onSessionDeleted, onSessionTitleUpdated }) => {
  const { sessions, runningIds, contentRevision, reload } = useChatSessionList(rootPath, running)
  const [query, setQuery] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ChatSessionMeta | null>(null)
  const [renameTarget, setRenameTarget] = useState<ChatSessionMeta | null>(null)
  const context = useContextMenu<string>(rootPath)
  const menuTarget = sessions.find(item => item.id === context.menu?.target)

  const needle = query.trim()
  const pattern = useMemo(() => needle ? chatSearchPattern(needle) : null, [needle])
  const [results, setResults] = useState<{ needle: string; rootPath: string; groups: Map<string, ChatSearchHit[]> }>()
  const matches = results && results.needle === needle && results.rootPath === rootPath ? results.groups : null
  useEffect(() => {
    if (!rootPath || !needle) return
    let active = true
    let searching = false
    const timer = window.setTimeout(async () => {
      try {
        searching = true
        const hits = await window.electronAPI.chatSearchMessages(rootPath, needle)
        if (!active) return
        const groups = new Map<string, ChatSearchHit[]>()
        for (const hit of hits) {
          const group = groups.get(hit.sessionId)
          if (group) group.push(hit)
          else groups.set(hit.sessionId, [hit])
        }
        setResults({ needle, rootPath, groups })
      } catch (error) {
        if (!active) return
        setResults({ needle, rootPath, groups: new Map() })
        showError('搜索会话内容失败', error)
      } finally { searching = false }
    }, 200)
    return () => {
      active = false
      window.clearTimeout(timer)
      if (searching) void window.electronAPI.chatSearchMessages(rootPath, '').catch(() => {})
    }
  }, [rootPath, needle, contentRevision])

  const visibleSessions = useMemo(() => pattern ? sessions.filter(session =>
    pattern.test(session.title) || matches?.has(session.id)) : sessions,
  [pattern, sessions, matches])

  const handleDelete = async () => {
    if (!rootPath || !deleteTarget || runningIds.has(deleteTarget.id)) return
    const deletedId = deleteTarget.id
    setDeleteTarget(null)
    try {
      await window.electronAPI.chatDeleteSession(rootPath, deletedId)
      await reload()
      onSessionDeleted(deletedId)
      showToast('info', '会话已删除')
    } catch (error) {
      showError('删除会话失败', error)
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
      await reload()
      onSessionTitleUpdated(sessionId, title)
      showToast('info', '会话标题已修改')
    } catch (error) {
      showError('修改会话标题失败', error)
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
        <Button variant="primary" className="min-h-7 px-2.5 py-1 text-xs" onClick={onNewSession}><Plus size={13} />新建</Button>
      </header>

      <div className="aw-explorer-search">
        <label className="aw-search-field">
          <Search size={13} className="aw-text-muted" />
          <Input className="min-w-0 flex-1 bg-transparent py-1.5 text-xs outline-none" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索历史会话" />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {visibleSessions.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center aw-text-muted"><MessageSquare size={28} /><span className="text-xs">{needle ? matches ? '没有匹配的会话' : '搜索中…' : '开始一次新的创作对话'}</span></div>
        ) : visibleSessions.map(item => (
          <div key={item.id} className="group relative mb-1">
            <Button {...context.bind(item.id)} className="aw-list-item chat-session-item" aria-pressed={activeSessionId === item.id} onClick={() => onSelectSession(item.id)}>
              <div className="truncate text-xs font-medium">{highlight(item.title, pattern)}</div>
              <div className="mt-1.5 text-xs aw-text-muted">{runningIds.has(item.id) ? <span className="text-accent">生成中</span> : formatSessionTime(item.createdAt)}</div>
            </Button>
            {matches?.get(item.id)?.map(hit => (
              <Button key={hit.messageId} className="chat-search-hit" onClick={() => onSelectSession(item.id, hit.messageId)}>
                <span>{hit.role === 'user' ? '你' : 'AI'}</span>
                <span>{highlight(hit.excerpt, pattern)}</span>
              </Button>
            ))}
          </div>
        ))}
      </div>

      <PromptDialog visible={Boolean(renameTarget)} title="修改会话标题" defaultValue={renameTarget?.title} placeholder={`最多 ${TITLE_MAX_LENGTH} 个字符`} maxLength={TITLE_MAX_LENGTH} onConfirm={value => void handleRename(value)} onCancel={() => setRenameTarget(null)} />
      <ConfirmDialog visible={Boolean(deleteTarget)} title="删除会话" message={`永久删除“${deleteTarget?.title ?? ''}”？此操作无法撤销。`} onConfirm={() => void handleDelete()} onCancel={() => setDeleteTarget(null)} />
      {context.menu && menuTarget && <ContextMenu key={context.menu.instanceId} {...context.menu} title={menuTarget.title} label="会话操作" onClose={context.close}>
        <Button onClick={() => setRenameTarget(menuTarget)}><Pencil size={15} />修改会话标题</Button>
        <div role="separator" className="aw-menu-separator" />
        <Button disabled={runningIds.has(menuTarget.id)} className="aw-menu-danger" onClick={() => setDeleteTarget(menuTarget)}><Trash2 size={15} />删除会话</Button>
      </ContextMenu>}
    </div>
  )
}
