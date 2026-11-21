import { useState, type ComponentProps } from 'react'
import type { ChatDialog } from './ChatDialog'
import type { ChatExplorer } from './ChatExplorer'
import type { ChatSessionCommand } from './chat-state'

export function useChatNavigation(rootPath: string | null): {
  explorer: ComponentProps<typeof ChatExplorer>
  dialog: Pick<ComponentProps<typeof ChatDialog>, 'sessionCommand' | 'onActiveSessionChange'>
  reset: () => void
} {
  const [activeSessionId, setActiveSessionId] = useState('')
  const [sessionCommand, setSessionCommand] = useState<ChatSessionCommand>()
  return {
    explorer: {
      rootPath, activeSessionId,
      onSelectSession: sessionId => {
        setActiveSessionId(sessionId)
        setSessionCommand({ kind: 'select', sessionId })
      },
      onNewSession: () => {
        setActiveSessionId('')
        setSessionCommand({ kind: 'new' })
      },
      onSessionDeleted: sessionId => {
        setActiveSessionId(current => current === sessionId ? '' : current)
        setSessionCommand({ kind: 'deleted', sessionId })
      },
      onSessionTitleUpdated: (sessionId, title) => setSessionCommand({ kind: 'title', sessionId, title }),
    },
    dialog: { sessionCommand, onActiveSessionChange: setActiveSessionId },
    reset: () => { setActiveSessionId(''); setSessionCommand(undefined) },
  }
}
