import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatSessionMeta } from '../../global';
import { CHAT_SESSIONS_UPDATED_EVENT } from '../../constants';
import { showError } from '../../utils/toastManager';

export function useChatSessionList(rootPath: string | null) {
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

  return { sessions, reload };
}
