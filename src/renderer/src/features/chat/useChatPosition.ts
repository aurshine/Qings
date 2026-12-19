import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  const versionAnchor = useRef<{ id: string; bottom: number } | null>(null);

  const preserveVersionPosition = (messageId: string, replacementId: string) => {
    const entry = messageElementsRef.current.get(messageId);
    if (entry) versionAnchor.current = { id: replacementId, bottom: entry.getBoundingClientRect().bottom };
  };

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

  useLayoutEffect(() => {
    const list = listRef.current;
    const anchor = versionAnchor.current;
    versionAnchor.current = null;
    if (!list) return;
    const entry = anchor && messageElementsRef.current.get(anchor.id);
    if (anchor && entry) {
      // Align the version controls even when the new message has a different height.
      list.scrollBy({ top: entry.getBoundingClientRect().bottom - anchor.bottom, behavior: 'instant' });
      syncConversationPosition(list);
    } else if (shouldAutoScrollRef.current) {
      list.scrollTo({ top: list.scrollHeight });
      setShowScrollToBottom(false);
    }
  }, [session.messages]);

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

  return { activeTurnId, showScrollToBottom, listRef, shouldAutoScrollRef, messageElementsRef, preserveVersionPosition, handleMessageListScroll, handleMessageListWheel, handleJumpToTurn, handleScrollToBottom }
}
