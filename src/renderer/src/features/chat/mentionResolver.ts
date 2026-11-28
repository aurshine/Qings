import type { SelectedTextContext } from '../../global';

type ResolvedValue = { type: 'text'; content: string } | { type: 'passthrough' };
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
): MentionResolver {
  const selection = selectedTextContext ? { ...selectedTextContext } : null;
  return { async resolve(name) {
    if (name === 'selectedText') {
      if (!selection?.text) throw new Error('当前没有选中文本，请先选择要引用的内容');
      if (!selection.sourcePath?.startsWith('/')) throw new Error('无法确定选区的来源路径，请从项目资源重新选择');
      return { type: 'text', content: `<SelectedText path="${escapeXml(selection.sourcePath)}" offset="${selection.offset}" limit="${selection.limit}">\n${escapeXml(selection.text)}\n</SelectedText>` };
    }
    return { type: 'passthrough' };
  } };
}

export async function resolveMentionsToContext(names: string[], resolver: MentionResolver): Promise<{ context: string }> {
  const parts: string[] = [];
  for (const name of names) {
    const resolved = await resolver.resolve(name);
    if (resolved.type === 'text') parts.push(resolved.content);
  }
  const context = parts.join('\n\n');
  if (context.length > 120_000) throw new Error('引用内容超过 12 万字符，请缩小引用范围');
  return { context };
}
