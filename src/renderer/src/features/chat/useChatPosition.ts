import React, { useEffect, useRef, useState } from 'react'
import type { ChatSession } from '../../global'
import type { ChatTurnSummary } from './ChatTurnNavigator'

const AUTO_SCROLL_BOTTOM_THRESHOLD = 48;


function isNearScrollBottom(element: HTMLDivElement) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= AUTO_SCROLL_BOTTOM_THRESHOLD;
}

export function useChatPosition(session: ChatSession, userTurns: ChatTurnSummary[]) {
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const messageElementsRef = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      setShowScrollToBottom(false);
    }
  }, [session.messages]);

  useEffect(() => {
    setActiveTurnId(userTurns.at(-1)?.id ?? null);
  }, [session.id]);

  const syncConversationPosition = (element: HTMLDivElement) => {
    const nearBottom = isNearScrollBottom(element);
    shouldAutoScrollRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom);
    if (nearBottom) {
      setActiveTurnId(userTurns.at(-1)?.id ?? null);
      return;
    }

    const containerTop = element.getBoundingClientRect().top;
    let currentId = userTurns[0]?.id ?? null;
    for (const turn of userTurns) {
      const node = messageElementsRef.current.get(turn.id);
      if (!node) continue;
      if (node.getBoundingClientRect().top <= containerTop + 96) currentId = turn.id;
      else break;
    }
    setActiveTurnId(currentId);
  };

  const handleMessageListScroll = (event: React.UIEvent<HTMLDivElement>) => {
    syncConversationPosition(event.currentTarget);
  };

  const handleMessageListWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.deltaY < 0) {
      shouldAutoScrollRef.current = false;
    }
  };

  const handleJumpToTurn = (messageId: string) => {
    const element = messageElementsRef.current.get(messageId);
    if (!element) return;
    shouldAutoScrollRef.current = false;
    setActiveTurnId(messageId);
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleScrollToBottom = () => {
    shouldAutoScrollRef.current = true;
    setShowScrollToBottom(false);
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  };

  return { activeTurnId, showScrollToBottom, listRef, shouldAutoScrollRef, messageElementsRef, handleMessageListScroll, handleMessageListWheel, handleJumpToTurn, handleScrollToBottom }
}
