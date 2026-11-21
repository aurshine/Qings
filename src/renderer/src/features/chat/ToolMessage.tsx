import { Button } from '../../components/ui/controls'
import React, { useState } from 'react';
import { ChevronRight, Wrench } from 'lucide-react';
import type { ToolMessageUi } from '../../global';
import { ToolDetails } from './ToolDetails';

export const ToolMessage: React.FC<{ message: ToolMessageUi }> = ({ message }) => {
  const [open, setOpen] = useState(false);
  let partial = false;
  try {
    const details = JSON.parse(message.displayDetails ?? message.output ?? '{}');
    partial = message.status === 'success' && (
      (message.toolName === 'read' && details.items?.some((item: { error?: unknown }) => typeof item.error === 'string')) ||
      (message.toolName === 'search' && details.errors?.length > 0));
  } catch { /* Plain text results use the recorded execution status. */ }
  const displayName = message.toolDisplayName || message.toolName.replaceAll('_', ' ');
  return (
    <div className="chat-tool-card px-3 py-2.5 text-xs">
      <Button type="button" className="flex w-full items-center gap-2 text-left cursor-pointer" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent"><Wrench size={12} /></span>
        <span className="min-w-0 truncate font-medium">调用工具：{displayName}</span>
        <span className={`ml-auto shrink-0 ${message.status === 'error' || partial ? 'text-danger' : message.status === 'success' ? 'text-success' : 'aw-text-muted'}`}>
          {message.status === 'running' ? '运行中…' : partial ? '含失败项' : message.status === 'success' ? '已完成' : '调用失败'}
        </span>
        <ChevronRight size={13} className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
      </Button>
      {open && (
        <div className="mt-2.5 max-h-96 overflow-auto border-t pt-3" style={{ borderColor: 'var(--aw-border-soft)' }}>
          {message.error && !message.displayDetails && <div className="mb-2 whitespace-pre-wrap break-words text-danger">{message.error}</div>}
          {message.status === 'running'
            ? <p className="aw-text-muted">工具正在执行，完成后显示实际结果。</p>
            : (message.displayDetails ?? message.output)
              ? <ToolDetails result={message.displayDetails ?? message.output!} toolName={message.toolName} input={message.input} />
              : !message.error && <p className="aw-text-muted">此调用未记录详细结果。</p>}
        </div>
      )}
    </div>
  );
};
