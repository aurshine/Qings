import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatSessionMeta } from '../../global';
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants';
import { showError } from '../../utils/toastManager';

const noRuns: ChatSessionMeta[] = [];

export function useChatSessionList(rootPath: string | null, running: ChatSessionMeta[] = noRuns) {
  const [sessions, setSessions] = useState<ChatSessionMeta[]>([]);
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const request = ++generation.current;
    try {
      const next = rootPath ? await window.electronAPI.chatListSessions(rootPath) : [];
      if (request === generation.current) setSessions(next);
    } catch (error) {
      if (request === generation.current) showError('加载会话列表失败', error);
    }
  }, [rootPath]);

  useEffect(() => {
    setSessions([]);
    void reload();
    window.addEventListener(CHAT_SESSIONS_UPDATED_EVENT, reload);
    return () => {
      generation.current++;
      window.removeEventListener(CHAT_SESSIONS_UPDATED_EVENT, reload);
    };
  }, [reload]);

  // A first response can still be streaming before Pi exposes a session file.
  const { merged, ids } = useMemo(() => {
    const ids = new Set(running.map(item => item.id));
    const merged = [...running, ...sessions.filter(item => !ids.has(item.id))]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return { merged, ids };
  }, [running, sessions]);
  return { sessions: merged, runningIds: ids, reload };
}
