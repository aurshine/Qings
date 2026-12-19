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
import { ArrowLeft, ArrowUp, ChevronRight, File, Folder, ImagePlus, Loader2, Pencil, Plus, TextSelect, Square, X } from 'lucide-react';
import type { PendingInput } from './useChatStream';
import type { ChatMessage, ChatImageAttachment, SelectedTextContext } from '../../global';
import type { ChatBodyPart } from '../../../../shared/app-contracts';
import { chatImageLabel, nameNewChatImages } from '../../../../shared/chat-image-references';
import type { Editor, JSONContent } from '@tiptap/core';
import { formatMention, mentionPathQuery, parseMentions } from './mentionResolver';
import { useChatMentions } from './useChatMentions';
import { ChatImagePreview } from './ChatImagePreview';
import { showError, showToast } from '../../utils/toastManager';

const CHAT_IMAGES_DIRECTORY = '/images';

interface MentionItem {
  type: 'selectedText' | 'directory' | 'file' | 'image';
  label: string;
  varName: string;
  displayName?: string;
  preview?: string;
  imageUrl?: string;
}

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

import { MAX_TURN_IMAGES as MAX_IMAGE_COUNT, MAX_IMAGE_BYTES, MAX_TURN_IMAGE_BYTES as MAX_TOTAL_IMAGE_BYTES } from '../../../../shared/image-limits';
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
type AllowedImageType = typeof ALLOWED_IMAGE_TYPES[number];

function imageType(file: File): AllowedImageType | null {
  if ((ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) return file.type as AllowedImageType;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'png') return 'image/png';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'gif') return 'image/gif';
  return null;
}

function readImage(file: File, mimeType: AllowedImageType): Promise<ChatImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`无法读取图片：${file.name}`));
        return;
      }
      const dataUrl = reader.result.replace(/^data:[^;]*;/, `data:${mimeType};`);
      const id = globalThis.crypto.randomUUID();
      resolve({
        id,
        assetId: id,
        name: '',
        originalName: file.name || '图片',
        mimeType,
        dataUrl,
        size: file.size,
      });
    };
    reader.readAsDataURL(file);
  });
}

function collectMentionTokens(doc: JSONContent): { ids: string[]; labels: string[] } {
  const ids: string[] = [];
  const labels: string[] = [];
  const walk = (node: JSONContent) => {
    if (!node) return;
    if (node.type === 'mention') {
      ids.push(String(node.attrs?.id || node.attrs?.label || ''));
      labels.push(String(node.attrs?.label || node.attrs?.id || ''));
    }
    if (Array.isArray(node.content)) {
      node.content.forEach(walk);
    }
  };
  walk(doc);
  return { ids: ids.filter(Boolean), labels: labels.filter(Boolean) };
}

function imageMention(image: ChatImageAttachment): JSONContent {
  return { type: 'mention', attrs: { id: `image:${image.assetId}`, label: image.name || image.originalName } };
}

function mentionText(id: string, label: string) {
  return id.startsWith('image:') ? chatImageLabel(label) : formatMention(label);
}

function textNodes(text: string): JSONContent[] {
  return text.split(/\r\n|\r|\n/).flatMap((line, index, lines) => {
    const nodes: JSONContent[] = line ? [{ type: 'text', text: line }] : [];
    if (index < lines.length - 1) nodes.push({ type: 'hardBreak' });
    return nodes;
  });
}

function textToDocument(text: string, parts?: ChatBodyPart[], images: ChatImageAttachment[] = []) {
  const content = parts ? parts.flatMap(part => {
    if (part.type === 'text') return textNodes(part.text);
    const image = images.find(candidate => candidate.assetId === part.assetId);
    return [image ? imageMention(image) : { type: 'mention', attrs: { id: `image:${part.assetId}`, label: '图片' } }];
  }) : textNodes(text);
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content }],
  };
}

function collectBodyParts(doc: JSONContent): ChatBodyPart[] | undefined {
  const parts: ChatBodyPart[] = [];
  let text = '';
  for (const [index, paragraph] of (doc.content ?? []).entries()) {
    if (index) text += '\n';
    for (const node of paragraph.content ?? []) {
      if (node.type === 'text') text += node.text ?? '';
      if (node.type === 'hardBreak') text += '\n';
      if (node.type !== 'mention') continue;
      const id = String(node.attrs?.id ?? '');
      if (!id.startsWith('image:')) { text += mentionText(id, String(node.attrs?.label || id)); continue; }
      if (text) parts.push({ type: 'text', text });
      parts.push({ type: 'image_reference', assetId: id.slice('image:'.length) });
      text = '';
    }
  }
  if (!parts.length) return undefined;
  if (parts[0].type === 'text') parts[0].text = parts[0].text.trimStart();
  if (text.trimEnd()) parts.push({ type: 'text', text: text.trimEnd() });
  return parts;
}

function mentionAtCursor(editor: Editor) {
  const { empty, $from } = editor.state.selection;
  if (!empty || !$from.parent.isTextblock) return null;
  const { parent, parentOffset } = $from;
  const before = parent.textBetween(0, parentOffset, '\n', () => '\n');
  const match = /(?:^|\s)(@(?:"([^"\r\n]*)|([^\s@"]*)))$/.exec(before);
  if (!match) return null;
  const after = parent.textBetween(parentOffset, Math.min(parentOffset + 1, parent.content.size), '\n', () => '\n');
  if (after && !/^\s/.test(after)) return null;
  return { query: match[2] ?? match[3], from: $from.pos - match[1].length, to: $from.pos };
}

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
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [preview, setPreview] = useState<ChatImageAttachment>();
  const [isReadingImages, setIsReadingImages] = useState(false);
  const imageRead = React.useRef<object | null>(null);
  const pendingImageLabels = useMemo(() => nameNewChatImages(pendingImages.filter(image => !image.name).map(image => image.assetId), nextImageNumber), [pendingImages, nextImageNumber]);
  const [hasText, setHasText] = useState(false);
  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  const mentionListRef = React.useRef<HTMLDivElement | null>(null);
  const activeMentionRef = React.useRef<HTMLButtonElement | null>(null);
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
    setIsReadingImages(false);
    setPreview(undefined);
    return () => { imageRead.current = null; };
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

  const selectImages = async (files: File[]) => {
    if (!files.length || imageRead.current) return;
    const remainingSlots = MAX_IMAGE_COUNT - pendingImages.length;
    if (remainingSlots <= 0) {
      showToast('warning', `每条消息最多上传 ${MAX_IMAGE_COUNT} 张图片`);
      return;
    }

    const currentBytes = pendingImages.reduce((total, image) => total + image.size, 0);
    const accepted: Array<{ file: File; mimeType: AllowedImageType }> = [];
    let acceptedBytes = currentBytes;
    let rejectedFormat = false;
    let rejectedSize = false;
    for (const file of files) {
      if (accepted.length >= remainingSlots) break;
      const mimeType = imageType(file);
      if (!mimeType) {
        rejectedFormat = true;
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES || acceptedBytes + file.size > MAX_TOTAL_IMAGE_BYTES) {
        rejectedSize = true;
        continue;
      }
      accepted.push({ file, mimeType });
      acceptedBytes += file.size;
    }
    if (files.length > remainingSlots) showToast('warning', `每条消息最多上传 ${MAX_IMAGE_COUNT} 张图片`);
    if (rejectedFormat) showToast('warning', '仅支持 PNG、JPEG、WebP 和 GIF 图片');
    if (rejectedSize) showToast('warning', '单张图片不能超过 10 MB，且图片总大小不能超过 20 MB');
    if (!accepted.length) return;

    const read = {};
    imageRead.current = read;
    setIsReadingImages(true);
    try {
      const loaded = await Promise.all(accepted.map(item => readImage(item.file, item.mimeType)));
      if (imageRead.current === read) setPendingImages(current => [...current, ...loaded]);
    } catch (error) {
      if (imageRead.current === read) showError('读取图片失败', error);
    } finally {
      if (imageRead.current === read) {
        imageRead.current = null;
        setIsReadingImages(false);
      }
    }
  };

  const removeImage = (id: string) => {
    setPendingImages(images => images.filter(image => image.id !== id));
  };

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
    if (!editor || !canSend || imageRead.current) return;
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
        <div ref={mentionListRef} className="aw-popover absolute bottom-full left-0 right-0 z-20 mb-2 max-h-56 overflow-y-auto p-1.5 text-sm">
          {listing?.failed && <div role="status" className="px-3 py-2 text-xs aw-text-muted">无法加载目录</div>}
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
              accept={ALLOWED_IMAGE_TYPES.join(',')}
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
                  <Button disabled={isReadingImages || pendingImages.length >= MAX_IMAGE_COUNT}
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
