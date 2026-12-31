import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppSettingsState, ChatSession, ChatSessionMeta, SelectedTextContext } from '../../global'
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants'
import { showError } from '../../utils/toastManager'
import type { AnnotationAttachments } from './MentionInput'
import { createEmptySession, genId, normalizeLoadedSession, type ChatSessionCommand } from './chat-state'
import { useChatModel } from './useChatModel'
import { ChatSessionPane } from './ChatSessionPane'

export interface ChatDialogProps extends AnnotationAttachments {
  rootPath: string | null;
  appSettings: AppSettingsState;
  onSettingsPatch?: (patch: Partial<AppSettingsState>) => void;
  selectedTextContext?: SelectedTextContext | null;
  variant?: 'full' | 'sidebar';
  sessionCommand?: ChatSessionCommand;
  onRunningChange?: (sessions: ChatSessionMeta[]) => void;
  onActiveSessionChange: (sessionId: string) => void;
}

function pane(initial = createEmptySession()) {
  const { id, title, createdAt, updatedAt } = initial
  return { key: genId('pane'), initial, meta: { id, title, createdAt, updatedAt }, running: false }
}

function freshWorkspace() {
  const first = pane()
  return { active: first.key, panes: [first] }
}

// Keep session owners mounted across navigation. Only the foreground pane renders a timeline/editor.
export const ChatDialog: React.FC<ChatDialogProps> = props => {
  const { onActiveSessionChange, onRunningChange, ...paneProps } = props
  const { rootPath, appSettings, sessionCommand } = paneProps
  const modelState = useChatModel(appSettings, rootPath)
  const [workspace, setWorkspace] = useState(freshWorkspace)
  const navigation = useRef(0)
  const [creatingBranch, setCreatingBranch] = useState<string>()
  const copying = useRef(false)
  const active = workspace.panes.find(item => item.key === workspace.active)!
  const running = useMemo(() => workspace.panes.filter(item => item.running && item.meta.id).map(item => item.meta), [workspace.panes])
  useEffect(() => onRunningChange?.(running), [running, onRunningChange])
  useEffect(() => onActiveSessionChange(active.meta.id), [active.meta.id, onActiveSessionChange])
  useEffect(() => () => { navigation.current++ }, [rootPath])

  const report = useCallback((key: string, meta: ChatSessionMeta, running: boolean, retain: boolean) => {
    setWorkspace(current => {
      const previous = current.panes.find(item => item.key === key)
      if (!previous) return current
      if (current.active !== key && !retain) {
        return { ...current, panes: current.panes.filter(item => item.key !== key) }
      }
      if (previous.meta.id === meta.id && previous.meta.title === meta.title && previous.running === running) return current
      return { ...current, panes: current.panes.map(item => item.key === key ? { ...item, meta, running } : item) }
    })
  }, [])

  const open = (session: ChatSession) => {
    const next = pane(normalizeLoadedSession(session))
    setWorkspace(current => ({ active: next.key, panes: [...current.panes, next] }))
  }

  const select = async (id: string) => {
    const token = ++navigation.current
    const existing = workspace.panes.find(item => item.meta.id === id)
    if (existing) {
      setWorkspace(current => ({ ...current, active: existing.key }))
      return
    }
    if (!id) return open(createEmptySession())
    if (!rootPath) return
    try {
      const loaded = await window.electronAPI.chatLoadSession(rootPath, id)
      if (loaded && token === navigation.current) open(loaded)
    } catch (error) {
      if (token === navigation.current) showError('加载会话失败', error)
    }
  }

  const createBranch = async (id: string, point: string) => {
    if (!rootPath || copying.current) return
    const token = ++navigation.current
    copying.current = true
    setCreatingBranch(point)
    try {
      const branch = await window.electronAPI.chatBranchSession(rootPath, id, point)
      window.dispatchEvent(new CustomEvent(CHAT_SESSIONS_UPDATED_EVENT, { detail: 'content' }))
      if (token === navigation.current) open(branch)
    } catch (error) { showError('新建分支会话失败', error) }
    finally { copying.current = false; setCreatingBranch(undefined) }
  }

  const deleted = (id: string) => {
    navigation.current++
    const empty = pane()
    setWorkspace(current => {
      const panes = current.panes.filter(item => item.meta.id !== id)
      if (panes.some(item => item.key === current.active)) return { ...current, panes }
      const draft = panes.find(item => !item.meta.id)
      return draft ? { active: draft.key, panes } : { active: empty.key, panes: [...panes, empty] }
    })
  }

  useEffect(() => {
    if (sessionCommand?.kind === 'select') void select(sessionCommand.sessionId)
    if (sessionCommand?.kind === 'new') void select('')
    if (sessionCommand?.kind === 'deleted') deleted(sessionCommand.sessionId)
  }, [sessionCommand])

  return <>{workspace.panes.map(item => <ChatSessionPane {...paneProps} key={item.key} paneKey={item.key}
    initial={item.initial} active={item.key === workspace.active} running={running} modelState={modelState}
    report={report} select={select} createBranch={createBranch} creatingBranch={creatingBranch} deleted={deleted} />)}</>
}
