import type { Editor, JSONContent } from '@tiptap/core';
import type { ChatImageAttachment } from '../../global';
import type { ChatBodyPart } from '../../../../shared/app-contracts';
import { chatImageLabel } from '../../../../shared/chat-image-references';
import { formatMention } from './mentionResolver';

export function collectMentionTokens(doc: JSONContent): { ids: string[]; labels: string[] } {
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

export function mentionText(id: string, label: string) {
  return id.startsWith('image:') ? chatImageLabel(label) : formatMention(label);
}

function textNodes(text: string): JSONContent[] {
  return text.split(/\r\n|\r|\n/).flatMap((line, index, lines) => {
    const nodes: JSONContent[] = line ? [{ type: 'text', text: line }] : [];
    if (index < lines.length - 1) nodes.push({ type: 'hardBreak' });
    return nodes;
  });
}

export function textToDocument(text: string, parts?: ChatBodyPart[], images: ChatImageAttachment[] = []) {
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

export function collectBodyParts(doc: JSONContent): ChatBodyPart[] | undefined {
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

export function mentionAtCursor(editor: Editor) {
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
