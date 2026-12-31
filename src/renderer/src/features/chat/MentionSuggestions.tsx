import React, { useLayoutEffect } from 'react';
import { ChevronRight, File, Folder } from 'lucide-react';
import { Button } from '../../components/ui/controls';

export const CHAT_IMAGES_DIRECTORY = '/images';

export interface MentionItem {
  type: 'selectedText' | 'directory' | 'file' | 'image';
  label: string;
  varName: string;
  displayName?: string;
  preview?: string;
  imageUrl?: string;
}

interface SuggestionProps {
  items: MentionItem[];
  selectedIndex: number;
  query: string;
  failed?: boolean;
  browsingImages: boolean;
  insertMention: (item: MentionItem) => void;
  browseDirectory: (item: MentionItem) => void;
}

export function MentionSuggestions({ items, selectedIndex, query, failed, browsingImages, insertMention, browseDirectory }: SuggestionProps) {
  const mentionListRef = React.useRef<HTMLDivElement | null>(null);
  const activeMentionRef = React.useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    const list = mentionListRef.current;
    const active = activeMentionRef.current;
    if (!list || !active) return;

    if (active.offsetTop < list.scrollTop) {
      list.scrollTop = active.offsetTop;
    } else if (active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = active.offsetTop + active.offsetHeight - list.clientHeight;
    }
  }, [selectedIndex, items]);

  return (
    <div ref={mentionListRef} className="aw-popover absolute bottom-full left-0 right-0 z-20 mb-2 max-h-56 overflow-y-auto p-1.5 text-sm">
      {failed && <div role="status" className="px-3 py-2 text-xs aw-text-muted">无法加载目录</div>}
      {browsingImages && !items.length && <div role="status" className="px-3 py-2 text-xs aw-text-muted">{query === `${CHAT_IMAGES_DIRECTORY}/` ? '暂无图片' : '没有匹配的图片'}</div>}
      {items.map((item, index) => (
        <div key={`${item.type}-${item.varName}`} className="chat-mention-candidate flex rounded-lg">
          <Button
            ref={index === selectedIndex ? activeMentionRef : null}
            type="button"
            tabIndex={-1}
            aria-current={index === selectedIndex ? 'true' : undefined}
            className="chat-mention-option min-w-0 flex-1 px-3 py-2 text-left"
            onMouseDown={event => event.preventDefault()}
            onClick={() => insertMention(item)}
          >
            <div className="chat-mention-option-row flex items-center gap-2">
              {item.type === 'directory' && <Folder size={14} className="shrink-0" aria-hidden />}
              {item.type === 'file' && <File size={14} className="shrink-0" aria-hidden />}
              {item.imageUrl && <img src={item.imageUrl} alt="" className="h-8 w-8 shrink-0 rounded-sm object-contain" />}
              <div className="chat-mention-option-content min-w-0">
                <div className="truncate text-xs font-medium">{item.label}</div>
                {item.preview && <div className="mt-0.5 truncate text-xs aw-text-muted">{item.preview}</div>}
              </div>
            </div>
          </Button>
          {item.type === 'directory' && (
            <Button
              type="button"
              tabIndex={-1}
              aria-label={`展开 ${item.varName}`}
              className="shrink-0 px-2"
              onMouseDown={event => event.preventDefault()}
              onClick={() => browseDirectory(item)}
            >
              <ChevronRight size={14} aria-hidden />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
