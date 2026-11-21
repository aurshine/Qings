import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/controls'

const MAX_VISIBLE_TURNS = 9

export interface ChatTurnSummary {
  id: string
  content: string
  imageCount: number
}

interface ChatTurnNavigatorProps {
  turns: ChatTurnSummary[]
  activeId: string | null
  onJump: (id: string) => void
}

function turnLabel(turn: ChatTurnSummary) {
  return turn.content.replace(/\s+/g, ' ').trim()
    || (turn.imageCount > 0 ? `图片对话（${turn.imageCount} 张）` : '空白消息')
}

export const ChatTurnNavigator: React.FC<ChatTurnNavigatorProps> = ({ turns, activeId, onJump }) => {
  const [windowStart, setWindowStart] = useState(0)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const pendingFocus = useRef<string | null>(null)
  const maxStart = Math.max(0, turns.length - MAX_VISIBLE_TURNS)
  const start = Math.min(windowStart, maxStart)
  const visibleTurns = turns.slice(start, start + MAX_VISIBLE_TURNS)
  useEffect(() => {
    const index = turns.findIndex(turn => turn.id === activeId)
    setWindowStart(Math.max(0, Math.min(index - Math.floor(MAX_VISIBLE_TURNS / 2), maxStart)))
  }, [activeId, turns.length])
  useLayoutEffect(() => {
    if (pendingFocus.current) {
      buttons.current.get(pendingFocus.current)?.focus()
      pendingFocus.current = null
    }
  }, [start])

  if (!turns.length) return null

  return (
    <nav className="chat-turn-navigator" aria-label="用户对话导航" onWheel={event => {
      if (!event.deltaY) return
      event.stopPropagation()
      setWindowStart(Math.max(0, Math.min(start + (event.deltaY > 0 ? 1 : -1), maxStart)))
    }}>
      <ol>
        {visibleTurns.map((turn, offset) => <li key={turn.id} aria-posinset={start + offset + 1} aria-setsize={turns.length}>
          <Button
            ref={element => { if (element) buttons.current.set(turn.id, element); else buttons.current.delete(turn.id) }}
            className="chat-turn-navigator-item"
            aria-label={`第 ${start + offset + 1} 条提问，共 ${turns.length} 条：${turnLabel(turn)}`}
            aria-current={turn.id === activeId ? 'location' : undefined}
            data-edge={(offset === 0 && start > 0) || (offset === visibleTurns.length - 1 && start < maxStart) || undefined}
            onClick={() => onJump(turn.id)}
            onKeyDown={event => {
              if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? turns.length - 1
                : Math.max(0, Math.min(start + offset + (event.key === 'ArrowDown' ? 1 : -1), turns.length - 1))
              const button = buttons.current.get(turns[next].id)
              if (button) button.focus()
              else {
                pendingFocus.current = turns[next].id
                setWindowStart(Math.max(0, Math.min(next - Math.floor(MAX_VISIBLE_TURNS / 2), maxStart)))
              }
            }}
          ><span className="chat-turn-navigator-mark" aria-hidden="true" /></Button>
        </li>)}
      </ol>
    </nav>
  )
}
