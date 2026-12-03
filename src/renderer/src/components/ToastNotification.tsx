import { Button } from './ui/controls'
import React, { useEffect, useState, useCallback } from 'react';
import { X, XCircle, AlertTriangle, Info } from 'lucide-react';

export type ToastLevel = 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  level: ToastLevel;
  message: string;
  detail?: string;
  duration: number;
}

interface ToastNotificationProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

const LEVEL_ICON: Record<ToastLevel, React.ReactNode> = {
  error: <XCircle size={16} />,
  warning: <AlertTriangle size={16} />,
  info: <Info size={16} />,
};

const ToastNotification: React.FC<ToastNotificationProps> = ({ toast, onDismiss }) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const enterTimer = setTimeout(() => setVisible(true), 10);
    const exitTimer = setTimeout(() => {
      setVisible(false);
      setTimeout(() => onDismiss(toast.id), 260);
    }, toast.duration);

    return () => {
      clearTimeout(enterTimer);
      clearTimeout(exitTimer);
    };
  }, [toast.id, toast.duration, onDismiss]);

  const handleDismiss = useCallback(() => {
    setVisible(false);
    setTimeout(() => onDismiss(toast.id), 260);
  }, [toast.id, onDismiss]);

  return (
    <div
      role={toast.level === 'error' ? 'alert' : 'status'}
      className="aw-toast"
      data-level={toast.level}
      data-visible={visible ? 'true' : 'false'}
    >
      <div className="aw-toast-icon" aria-hidden="true">{LEVEL_ICON[toast.level]}</div>
      <div className="aw-toast-message select-text">
        <div className="aw-toast-title">{toast.message}</div>
        {toast.detail && <div className="aw-toast-detail">{toast.detail}</div>}
      </div>
      <Button aria-label="关闭通知" onClick={handleDismiss} className="aw-toast-close">
        <X size={14} />
      </Button>
    </div>
  );
};

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="aw-toast-stack">
      {toasts.map((toast) => (
        <ToastNotification key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
};
