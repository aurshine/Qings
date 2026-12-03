import React, { createContext, useContext, useState, useCallback, useLayoutEffect } from 'react';
import type { ToastLevel, ToastItem } from '../components/ToastNotification';
import { readDiagnosticMessage, redactDiagnostic } from '../../../shared/diagnostic-text';

const DISMISS_DURATIONS: Record<ToastLevel, number> = {
  error: 6000,
  warning: 4000,
  info: 3000,
};

const MAX_TOASTS = 3;
const MAX_TOAST_DETAIL_LENGTH = 160;

let nextId = 0;
function generateId(): string {
  nextId += 1;
  return `toast-${Date.now()}-${nextId}`;
}

interface ToastContextValue {
  toasts: ToastItem[];
  showToast: (level: ToastLevel, message: string, duration?: number) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let moduleShowToast: ((level: ToastLevel, message: string, duration?: number, cause?: unknown) => void) | null = null;

export function showToast(level: ToastLevel, message: string, duration?: number): void {
  if (moduleShowToast) {
    moduleShowToast(level, message, duration);
  }
}

export function showError(message: string, cause?: unknown): void {
  moduleShowToast?.('error', message, undefined, cause)
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleShowToast = useCallback(
    (level: ToastLevel, message: string, duration?: number, cause?: unknown) => {
      let detail = '';
      if (level === 'error') {
        message = redactDiagnostic(message.trim()) || '操作失败';
        const reason = readDiagnosticMessage(cause);
        if (reason !== message) {
          detail = reason.length > MAX_TOAST_DETAIL_LENGTH ? `${reason.slice(0, MAX_TOAST_DETAIL_LENGTH)}…` : reason;
        }
        const diagnostic = cause instanceof Error ? cause.stack ?? cause.message : cause == null ? '' : String(cause);
        const logEntry = `${message}\n${redactDiagnostic(diagnostic)}\n${new Error().stack ?? ''}`;
        void window.electronAPI.reportError('toast', logEntry).catch(error => console.error('[Qings UI] Error logging failed:', error));
      }
      const id = generateId();
      const toast: ToastItem = {
        id,
        level,
        message,
        detail,
        duration: duration ?? (detail ? 12000 : DISMISS_DURATIONS[level]),
      };

      setToasts((prev) => {
        if (level === 'error' && prev.some(item => item.level === level && item.message === message && item.detail === detail)) return prev;
        const next = [toast, ...prev];
        if (next.length > MAX_TOASTS) {
          return next.slice(0, MAX_TOASTS);
        }
        return next;
      });
    },
    [],
  );

  useLayoutEffect(() => {
    moduleShowToast = handleShowToast;
    return () => {
      moduleShowToast = null;
    };
  }, [handleShowToast]);

  return (
    <ToastContext.Provider value={{ toasts, showToast: handleShowToast, dismissToast }}>
      {children}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
