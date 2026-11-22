import type { ChatImageAttachment, SelectedTextContext } from '../../global';

type ResolvedValue = { type: 'text'; content: string } | { type: 'image_ref'; image: ChatImageAttachment } | { type: 'passthrough' };
interface MentionResolver { resolve(name: string): Promise<ResolvedValue> }

export function parseMentions(text: string): string[] {
  const results: string[] = [];
  const re = /@(?:"([^"]+)"|([^\s@]+))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) results.push(match[1] ?? match[2]);
  return Array.from(new Set(results));
}

export function mentionPathQuery(query: string) {
  const slash = query.lastIndexOf('/');
  return {
    directory: query.startsWith('/') ? query.slice(0, slash) || '/' : '/',
    prefix: query.startsWith('/') ? query.slice(slash + 1) : query,
  };
}

export function formatMention(label: string, open = false): string {
  return /[\s@]/.test(label) ? `@"${label}${open ? '' : '"'}` : `@${label}`;
}

export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function createMentionResolver(
  selectedTextContext: SelectedTextContext | null,
  images: ChatImageAttachment[],
): MentionResolver {
  const selection = selectedTextContext ? { ...selectedTextContext } : null;
  return { async resolve(name) {
    if (name === 'selectedText') {
      if (!selection?.text) throw new Error('当前没有选中文本，请先选择要引用的内容');
      if (!selection.sourcePath?.startsWith('/')) throw new Error('无法确定选区的来源路径，请从项目资源重新选择');
      return { type: 'text', content: `<SelectedText path="${escapeXml(selection.sourcePath)}" offset="${selection.offset}" limit="${selection.limit}">\n${escapeXml(selection.text)}\n</SelectedText>` };
    }
    if (name.startsWith('image:')) {
      const label = name.slice('image:'.length);
      const exact = images.find(candidate => candidate.assetId === label);
      const matches = images.filter(candidate => (candidate.originalName || candidate.name) === label);
      if (!exact && new Set(matches.map(image => image.assetId)).size > 1) throw new Error(`有多个同名图片，请从 @ 候选列表选择：${name}`);
      const image = exact ?? matches[0];
      if (!image) throw new Error(`引用的图片已不存在：${name}`);
      return { type: 'image_ref', image };
    }
    return { type: 'passthrough' };
  } };
}

export async function resolveMentionsToContext(names: string[], resolver: MentionResolver): Promise<{ context: string; images: ChatImageAttachment[] }> {
  const parts: string[] = [];
  const images: ChatImageAttachment[] = [];
  for (const name of names) {
    const resolved = await resolver.resolve(name);
    if (resolved.type === 'text') parts.push(resolved.content);
    if (resolved.type === 'image_ref' && !images.some(image => image.assetId === resolved.image.assetId)) images.push(resolved.image);
  }
  const context = parts.join('\n\n');
  if (context.length > 120_000) throw new Error('引用内容超过 12 万字符，请缩小引用范围');
  return { context, images };
}
