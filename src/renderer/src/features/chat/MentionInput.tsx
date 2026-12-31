import type { ManuscriptAnnotation } from '../../../../shared/manuscript-annotations'
import { Button, Input } from '../../components/ui/controls'
import { MenuSurface } from '../../components/ui/Menu'
import ViewportPortal from '../../components/ViewportPortal'
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Slice } from '@tiptap/pm/model';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Mention from '@tiptap/extension-mention';
import HardBreak from '@tiptap/extension-hard-break';
import Placeholder from '@tiptap/extension-placeholder';
import { UndoRedo } from '@tiptap/extensions/undo-redo';
import { ArrowLeft, ArrowUp, File, Folder, ImagePlus, Loader2, Pencil, Plus, TextSelect, Square, X } from 'lucide-react';
import type { PendingInput } from './useChatStream';
import type { ChatMessage, ChatImageAttachment, SelectedTextContext } from '../../global';
import type { ChatBodyPart } from '../../../../shared/app-contracts';
import { nameNewChatImages } from '../../../../shared/chat-image-references';
import type { Editor, JSONContent } from '@tiptap/core';
import { formatMention, mentionPathQuery, parseMentions } from './mentionResolver';
import { useChatMentions } from './useChatMentions';
import { ChatImagePreview } from './ChatImagePreview';
import { MAX_TURN_IMAGES, IMAGE_MIME_TYPES } from '../../../../shared/image-limits';
import { imageType, useChatImages } from './useChatImages';
import { CHAT_IMAGES_DIRECTORY, MentionSuggestions, type MentionItem } from './MentionSuggestions';
import { collectBodyParts, collectMentionTokens, mentionAtCursor, mentionText, textToDocument } from './mention-content';

export interface AnnotationAttachments {
  annotationBatch?: ManuscriptAnnotation[]
  onAnnotationBatchChange?: (ids: string[]) => void
}

function formatAnnotation(item: ManuscriptAnnotation, index: number) {
  const location = item.detached ? '原文已失联' : '第 ' + item.line + ' 行，第 ' + item.column + ' 列'
  return [
    '批注 ' + (index + 1) + ' · ' + item.path + ' · ' + location,
    (item.detached ? '最后摘录：' : '选区：') + JSON.stringify(item.quote),
    item.original !== item.quote && '批注时原文：' + JSON.stringify(item.original),
    '作者意见：' + item.comment,
  ].filter(Boolean).join('\n')
}

export interface ComposerDraft {
  document: JSONContent
  images: ChatImageAttachment[]
  references: string[]
  annotations: string[]
}

interface MentionInputProps extends AnnotationAttachments {
  projectRef: string | null;
  selectedTextContext: SelectedTextContext | null;
  previousImages: ChatImageAttachment[];
  nextImageNumber?: number;
  disabled?: boolean;
  isStreaming?: boolean;
  pending?: PendingInput[];
  steeringRequestId?: string;
  canAppend?: boolean;
  onDiscardPending?: (id: string) => void;
  onRestorePending?: (message: Extract<ChatMessage, { role: 'user' }>) => void;
  onCancelEdit?: () => void;
  savedDraft?: React.RefObject<ComposerDraft | null>;
  draftText?: string;
  draftResetKey?: number;
  draftImages?: ChatImageAttachment[];
  draftBodyParts?: ChatBodyPart[];
  controls?: React.ReactNode;
  footer?: React.ReactNode;
  onSend: (payload: ChatComposerSubmission) => void;
  onAbort?: () => void;
}

export interface ChatComposerSubmission { annotations?: string; text: string; mentions: string[]; images: ChatImageAttachment[]; bodyParts?: ChatBodyPart[] }

export const MentionInput: React.FC<MentionInputProps> = ({
  projectRef,
  selectedTextContext,
  annotationBatch = [], onAnnotationBatchChange,
  previousImages,
  nextImageNumber = 1,
  disabled,
  isStreaming, steeringRequestId, canAppend, pending = [], onDiscardPending, onRestorePending,
  savedDraft, onCancelEdit, draftText,
  draftResetKey,
  draftImages,
  draftBodyParts,
  controls,
  footer,
  onSend,
  onAbort,
}) => {
  const restored = React.useRef(savedDraft?.current);
  const [query, setQuery] = useState<string | null>(null);
  const [addMenu, setAddMenu] = useState<string | null>(null);
  const addTrigger = React.useRef<HTMLButtonElement>(null);
  const folder = useChatMentions(projectRef, addMenu?.startsWith('/') ? addMenu : null);
  const [references, setReferences] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const { pendingImages, setPendingImages, preview, setPreview, isReadingImages, selectImages, removeImage, reading } = useChatImages(projectRef, draftResetKey);
  const pendingImageLabels = useMemo(() => nameNewChatImages(pendingImages.filter(image => !image.name).map(image => image.assetId), nextImageNumber), [pendingImages, nextImageNumber]);
  const [hasText, setHasText] = useState(false);
  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  const insertedSelectionRef = React.useRef<{ sequence: number; sourcePath?: string } | null>(null);
  const directory = query === null ? null : mentionPathQuery(query).directory;
  const browsingImages = directory === CHAT_IMAGES_DIRECTORY;
  const listing = useChatMentions(projectRef, browsingImages ? null : directory);

  const items = useMemo<MentionItem[]>(() => {
    if (query === null) return [];
    const search = mentionPathQuery(query).prefix.toLowerCase();
    if (browsingImages) {
      const seen = new Set<string>();
      const imageItems: MentionItem[] = [];
      for (const image of [...previousImages, ...pendingImages]) {
        if (seen.has(image.assetId)) continue;
        seen.add(image.assetId);
        const name = image.name || pendingImageLabels.get(image.assetId) || image.originalName;
        if (!`${name} ${image.originalName}`.toLowerCase().includes(search)) continue;
        imageItems.push({ type: 'image', label: name, varName: `image:${image.assetId}`, displayName: name, preview: image.originalName, imageUrl: image.dataUrl });
      }
      return imageItems;
    }
    const startsWithSearch: MentionItem[] = [];
    const containsSearch: MentionItem[] = [];
    const entries = listing?.entries ?? [];
    const candidates = directory === '/' ? [{ name: 'images', path: CHAT_IMAGES_DIRECTORY, kind: 'directory' as const }, ...entries] : entries;
    for (const entry of candidates) {
      const match = entry.name.toLowerCase().indexOf(search);
      if (match < 0) continue;
      const matches = match === 0 ? startsWithSearch : containsSearch;
      matches.push({ type: entry.kind, label: `@${entry.path}`, varName: entry.path });
    }
    const paths = startsWithSearch.concat(containsSearch);
    if (query.startsWith('/')) return paths;
    const selected: MentionItem[] = selectedTextContext
      ? [{
          type: 'selectedText',
          label: '@selectedText',
          varName: 'selectedText',
          preview: selectedTextContext.text.slice(0, 30),
        }]
      : [];
    return selected.filter(item => `${item.label} ${item.preview ?? ''}`.toLowerCase().includes(search)).concat(paths);
  }, [browsingImages, directory, listing, previousImages, pendingImages, pendingImageLabels, query, selectedTextContext]);
  const selectedIndex = Math.min(activeIndex, items.length - 1);

  const updateQuery = (editor: Editor) => {
    const next = disabled ? null : mentionAtCursor(editor)?.query ?? null;
    setQuery(next);
    setActiveIndex(0);
  };

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      Document,
      Paragraph,
      Text,
      HardBreak,
      UndoRedo,
      Placeholder.configure({ placeholder: '给写作助手发消息…' }),
      Mention.configure({
        HTMLAttributes: {
          class: 'mention-node',
        },
        renderText({ node }) {
          return mentionText(String(node.attrs.id ?? ''), String(node.attrs.label || node.attrs.id || ''));
        },
        renderHTML({ options, node }) {
          return ['span', options.HTMLAttributes, mentionText(String(node.attrs.id ?? ''), String(node.attrs.label || node.attrs.id || ''))];
        },
      }),
    ],
    editorProps: {
      handlePaste: (_view, event) => {
        const clipboard = event.clipboardData;
        if (!clipboard) return false;
        const files = Array.from(clipboard.files).filter(file => file.type.startsWith('image/') || imageType(file));
        if (!files.length) return false;
        if (!disabled) void selectImages(files);
        return true;
      },
      // The default plain-text parser collapses consecutive newlines.
      clipboardTextParser: (text, context) => Slice.maxOpen(
        context.doc.type.schema.nodeFromJSON(textToDocument(text)).content,
      ),
      attributes: {
        class: 'mention-input',
        'aria-label': '输入对话内容',
        'aria-multiline': 'true',
        'aria-keyshortcuts': 'Control+Enter',
      },
      handleKeyDown: (_view, event) => {
        if (event.isComposing || event.keyCode === 229) return false;
        if (query !== null && event.key === 'Escape') {
          setQuery(null);
          return true;
        }
        if (query !== null && items.length > 0) {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex(index => Math.min(index + 1, items.length - 1));
            return true;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex(index => Math.max(Math.min(index, items.length - 1) - 1, 0));
            return true;
          }
          if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            const item = items[selectedIndex];
            if (event.key === 'Tab' && item.type === 'directory') browseDirectory(item);
            else insertMention(item);
            return true;
          }
        }
        if (event.key === 'Enter' && event.ctrlKey) {
          event.preventDefault();
          send();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      updateQuery(editor);
      setHasText(Boolean(editor.getText().trim()));
    },
    onSelectionUpdate: ({ editor }) => updateQuery(editor),
    onBlur: () => setQuery(null),
  });

  useLayoutEffect(() => {
    if (editor && !editor.isDestroyed) editor.setEditable(!disabled, false);
    if (disabled) {
      setQuery(null);
      setAddMenu(null);
    }
  }, [editor, disabled]);

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed || draftText === undefined) return;
    const snapshot = restored.current;
    editor.commands.setContent(snapshot?.document ?? textToDocument(draftText, draftBodyParts, [...previousImages, ...(draftImages ?? [])]));
    editor.commands.focus('end');
    setHasText(Boolean(editor.getText().trim()));
    setPendingImages(snapshot?.images ?? draftImages ?? []);
    restored.current = null;
  // The candidate list can refresh while composing. Only an explicit draft change restores the editor.
  }, [draftImages, draftText, draftBodyParts, draftResetKey, editor]);

  useLayoutEffect(() => {
    setReferences(savedDraft?.current?.references ?? []);
    onAnnotationBatchChange?.(savedDraft?.current?.annotations ?? []);
    setAddMenu(null);
  }, [draftResetKey, projectRef]);

  // Keep separate snapshots when switching conversations or editing a previous message.
  const attachments = React.useRef({ pendingImages, references, annotationBatch });
  attachments.current = { pendingImages, references, annotationBatch };
  useLayoutEffect(() => () => {
    if (!savedDraft || !editor || editor.isDestroyed) return;
    const { pendingImages: images, references, annotationBatch } = attachments.current;
    savedDraft.current = editor.isEmpty && !images.length && !references.length && !annotationBatch.length ? null : {
      document: editor.getJSON(), images, references, annotations: annotationBatch.map(item => item.id),
    };
  }, [editor, savedDraft]);

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const { state, view } = editor;
    const update = state.tr;
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'mention' || !node.attrs.id?.startsWith('image:')) return;
      const assetId = node.attrs.id.slice('image:'.length);
      const label = pendingImageLabels.get(assetId) ?? pendingImages.find(image => image.assetId === assetId)?.name
        ?? previousImages.find(image => image.assetId === assetId)?.name ?? '图片已移除';
      if (label !== node.attrs.label) update.setNodeMarkup(pos, undefined, { ...node.attrs, label });
    });
    if (update.docChanged) view.dispatch(update.setMeta('addToHistory', false));
  }, [editor, pendingImages, pendingImageLabels, previousImages]);

  useEffect(() => {
    if (!selectedTextContext) { insertedSelectionRef.current = null; return; }
    if (!editor || editor.isDestroyed || disabled) return;
    const { sequence, sourcePath } = selectedTextContext;
    const previous = insertedSelectionRef.current;
    if (previous?.sequence === sequence && previous.sourcePath === sourcePath) return;
    // Wait for the sidebar to expand and any initial draft reset to finish.
    const pending = window.setTimeout(() => {
      if (editor.isDestroyed) return;
      const text = editor.getText({ blockSeparator: '\n' });
      const tokens = collectMentionTokens(editor.getJSON());
      const alreadyInserted = tokens.ids.includes('selectedText') || parseMentions(text).includes('selectedText');
      if (alreadyInserted || references.includes('selectedText')) editor.commands.focus('end');
      else {
        const content: JSONContent[] = [];
        if (text && !/\s$/.test(text)) content.push({ type: 'text', text: ' ' });
        content.push({ type: 'mention', attrs: { id: 'selectedText', label: 'selectedText' } }, { type: 'text', text: ' ' });
        editor.chain().focus('end').insertContent(content).run();
      }
      insertedSelectionRef.current = { sequence, sourcePath };
      setQuery(null);
    }, 0);
    return () => window.clearTimeout(pending);
  }, [editor, selectedTextContext, draftText, draftImages, draftResetKey, disabled, references]);

  const replaceQuery = (content: JSONContent[]) => {
    const range = editor && mentionAtCursor(editor);
    if (!editor || !range || disabled) return;
    editor.chain().focus().insertContentAt({ from: range.from, to: range.to }, content).run();
  };

  const browseDirectory = (item: MentionItem) => {
    replaceQuery([{ type: 'text', text: formatMention(`${item.varName}/`, true) }]);
  };

  const insertMention = (item: MentionItem) => {
    if (item.varName === CHAT_IMAGES_DIRECTORY) {
      browseDirectory(item);
      return;
    }
    replaceQuery([
      { type: 'mention', attrs: { id: item.varName, label: item.displayName ?? item.varName } },
      { type: 'text', text: ' ' },
    ]);
    setQuery(null);
  };

  const addReference = (id: string) => {
    if (!editor) return;
    if (!parseMentions(editor.getText()).includes(id)) {
      setReferences(current => current.includes(id) ? current : [...current, id]);
    }
    setAddMenu(null);
    editor.commands.focus();
  };

  const hasDraft = hasText || !!pendingImages.length || !!references.length || !!annotationBatch.length;
  const showStop = isStreaming && !hasDraft;
  const canSend = hasDraft && !disabled && !isReadingImages && (!isStreaming || canAppend);
  const send = () => {
    if (!editor || !canSend || reading()) return;
    // Each paragraph boundary is one visible line break in the composer.
    const draft = editor.getText({ blockSeparator: '\n' }).trim();
    const inline = parseMentions(draft);
    const attached = references.filter(id => !inline.includes(id)).map(id => formatMention(id)).join(' ');
    const text = [draft, attached].filter(Boolean).join('\n');
    if (!text && pendingImages.length === 0 && !annotationBatch.length) return;
    const doc = editor.getJSON();
    const tokens = collectMentionTokens(doc);
    const bodyParts = collectBodyParts(doc);
    if (bodyParts && attached) bodyParts.push({ type: 'text', text: '\n' + attached });
    const mentionText = bodyParts?.map(part => part.type === 'text' ? part.text : '\n').join('') ?? text;
    const mentions = Array.from(new Set([...tokens.ids.filter(id => !id.startsWith('image:')), ...parseMentions(mentionText).filter(name => !tokens.labels.includes(name))]));
    // Snapshot after resolving explicit mentions so @ in quoted fiction never attaches a resource.
    const annotations = annotationBatch.map(formatAnnotation).join('\n\n');
    onSend({ text, mentions, images: pendingImages, bodyParts, annotations });
    setQuery(null);
  };

  return (
    <div className="chat-composer relative w-full min-w-0 px-4 py-4 sm:px-6">
      <div className="chat-composer-content relative mx-auto w-full min-w-0">
      {!!pending.length && <div className="mb-2 max-h-24 overflow-auto text-xs" aria-label="追加消息列表">
        {pending.map(({ message: item, requestId }) => <div key={item.id} className="flex items-center gap-2 py-1">
          <span className="shrink-0 aw-text-muted">{requestId === steeringRequestId ? '待追加' : '未发送'}</span>
          <span className="min-w-0 flex-1 truncate">{item.content || item.images?.map(image => image.originalName).join('、')}</span>
          {requestId !== steeringRequestId && <>
            <Button type="button" disabled={hasDraft || disabled || isReadingImages} onClick={() => onRestorePending?.(item)}>恢复到输入框</Button>
            <Button type="button" aria-label="移除未发送消息" onClick={() => onDiscardPending?.(item.id)}><X size={13} /></Button>
          </>}
        </div>)}
      </div>}
      {query !== null && (items.length > 0 || listing?.failed || browsingImages) && (
        <MentionSuggestions items={items} selectedIndex={selectedIndex} query={query} failed={listing?.failed}
          browsingImages={browsingImages} insertMention={insertMention} browseDirectory={browseDirectory} />
      )}

        <div className="chat-composer-surface">
          {onCancelEdit && <div className="chat-edit-bar">
            <Pencil size={14} aria-hidden />正在编辑消息
            <Button type="button" disabled={disabled} onClick={onCancelEdit}>取消编辑</Button>
          </div>}
          {(references.length > 0 || annotationBatch.length > 0) && <div className="chat-reference-list">
            {annotationBatch.map((item, index) => <div key={item.id} className="chat-reference chat-annotation">
              <details>
                <summary><TextSelect size={14} /><span>批注 {index + 1} · {item.comment.slice(0, 16)}</span></summary>
                <div>{formatAnnotation(item, index)}</div>
              </details>
              <Button aria-label={`移除批注 ${index + 1}`} disabled={disabled}
                onClick={() => onAnnotationBatchChange?.(annotationBatch.filter(note => note.id !== item.id).map(note => note.id))}><X size={13} /></Button>
            </div>)}
            {references.map(id => {
              const selection = id === 'selectedText';
              const path = selection ? selectedTextContext?.sourcePath : id;
              const name = path?.split('/').at(-1) || '选区已失效';
              return <div key={id} className="chat-reference">
                <details>
                  <summary>{selection ? <TextSelect size={14} /> : <File size={14} />}<span>{name}</span></summary>
                  <div>{path}{selection && <blockquote>{selectedTextContext?.text}</blockquote>}</div>
                </details>
                <Button aria-label={`移除引用 ${name}`} disabled={disabled}
                  onClick={() => setReferences(current => current.filter(value => value !== id))}><X size={13} /></Button>
              </div>;
            })}
          </div>}
          {pendingImages.length > 0 && (
            <div className="chat-image-attachments flex gap-4 overflow-x-auto px-2 pb-1 pt-4">
              {pendingImages.map(image => (
                <div key={image.id} className="chat-image-attachment relative shrink-0">
                  <Button type="button" className="chat-image-thumbnail h-12 min-w-10 overflow-hidden rounded-lg border" style={{ borderColor: 'var(--aw-border)' }}
                    aria-label={`预览图片 ${image.originalName}`} onClick={() => setPreview(image)}>
                    <img src={image.dataUrl || undefined} alt={image.originalName} className="h-full w-auto max-w-48 object-contain" />
                  </Button>
                  <Button
                    type="button"
                    className="chat-image-remove"
                    disabled={disabled}
                    onClick={() => removeImage(image.id)}
                    aria-label={`删除图片 ${image.originalName}`}
                  >
                    <X size={16} strokeWidth={2.5} aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="min-w-0">
            <Input
              ref={imageInputRef}
              type="file"
              accept={IMAGE_MIME_TYPES.join(',')}
              multiple
              className="hidden"
              onChange={event => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                void selectImages(files);
              }}
            />
            <EditorContent editor={editor} />
            <div className="chat-composer-toolbar">
              <Button
                ref={addTrigger}
                type="button"
                className="chat-composer-icon"
                disabled={disabled || !editor}
                onClick={() => setAddMenu(addMenu ? null : 'add')}
                aria-label="添加上下文" aria-haspopup="menu" aria-expanded={addMenu !== null}
              >
                {isReadingImages ? <Loader2 size={15} className="animate-spin" /> : <Plus size={18} />}
              </Button>
              {addMenu && <ViewportPortal><MenuSurface key={addMenu} label="添加上下文" triggerRef={addTrigger}
                anchor={addTrigger.current ?? undefined} placement="bottom" className="chat-add-menu"
                closeOnSelect={false} onClose={() => setAddMenu(null)}>
                {addMenu === 'add' ? <>
                  <Button disabled={isReadingImages || pendingImages.length >= MAX_TURN_IMAGES}
                    onClick={() => { setAddMenu(null); imageInputRef.current?.click(); }}><ImagePlus size={15} />添加图片</Button>
                  <Button onClick={() => setAddMenu('/')}><File size={15} />引用文件</Button>
                  {selectedTextContext?.text && selectedTextContext.sourcePath && <Button
                    onClick={() => addReference('selectedText')}><TextSelect size={15} />引用当前选区</Button>}
                </> : <>
                  <Button onClick={() => setAddMenu(addMenu === '/' ? 'add' : addMenu.slice(0, addMenu.lastIndexOf('/')) || '/')}>
                    <ArrowLeft size={15} /><span>{addMenu}</span>
                  </Button>
                  {folder?.entries.map(entry => <Button key={entry.path}
                    onClick={() => entry.kind === 'directory' ? setAddMenu(entry.path) : addReference(entry.path)}>
                    {entry.kind === 'directory' ? <Folder size={15} /> : <File size={15} />}<span>{entry.name}</span>
                  </Button>)}
                  {!folder?.entries.length && <div role="status">{!folder ? '加载中…' : folder.failed ? '无法加载目录' : '空目录'}</div>}
                </>}
              </MenuSurface></ViewportPortal>}
              <div className="chat-composer-controls">{controls}</div>
              <Button variant="primary" type="button" className="chat-composer-submit"
                data-streaming={showStop || undefined} aria-label={showStop ? '停止生成' : '发送消息'}
                disabled={!showStop && !canSend} onClick={showStop ? onAbort : send}>
                {showStop ? <Square size={12} fill="currentColor" aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
              </Button>
            </div>
          </div>
        </div>
        {footer}
      </div>
      <ChatImagePreview image={preview} onClose={() => setPreview(undefined)} />
      </div>
  );
};
