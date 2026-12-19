import { useState, type ComponentProps } from 'react'
import type { ChatSessionMeta } from '../../global'
import type { ChatDialog } from './ChatDialog'
import type { ChatExplorer } from './ChatExplorer'
import type { ChatSessionCommand } from './chat-state'

export function useChatNavigation(rootPath: string | null): {
  explorer: ComponentProps<typeof ChatExplorer>
  dialog: Pick<ComponentProps<typeof ChatDialog>, 'sessionCommand' | 'onActiveSessionChange' | 'onRunningChange'>
  reset: () => void
} {
  const [running, setRunning] = useState<ChatSessionMeta[]>([])
  const [activeSessionId, setActiveSessionId] = useState('')
  const [sessionCommand, setSessionCommand] = useState<ChatSessionCommand>()
  return {
    explorer: {
      rootPath, activeSessionId, running,
      onSelectSession: (sessionId, messageId) => setSessionCommand({ kind: 'select', sessionId, messageId }),
      onNewSession: () => setSessionCommand({ kind: 'new' }),
      onSessionDeleted: sessionId => {
        setActiveSessionId(current => current === sessionId ? '' : current)
        setSessionCommand({ kind: 'deleted', sessionId })
      },
      onSessionTitleUpdated: (sessionId, title) => setSessionCommand({ kind: 'title', sessionId, title }),
    },
    dialog: { sessionCommand, onRunningChange: setRunning, onActiveSessionChange: setActiveSessionId },
    reset: () => { setRunning([]); setActiveSessionId(''); setSessionCommand(undefined) },
  }
}
