import { isMap, isScalar, parseDocument, Scalar, visit } from 'yaml'
import { VfsError, type AttributeValue } from './contracts'

export function* contentLines(text: string): IterableIterator<string> {
  for (const match of text.matchAll(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g)) yield match[0]
}

type Header = { document: ReturnType<typeof parseDocument>; attributes: Record<string, AttributeValue>; end: number; newline: string }

function inspect(raw: string): Header | { error: string } | null {
  const opening = /^\uFEFF?---(\r\n|\n|\r|$)/.exec(raw)
  if (!opening) return null
  const tail = raw.slice(opening[0].length)
  const closing = /(?:^|(?<=[\r\n]))---(?:\r\n|\n|\r|$)/.exec(tail)
  if (!closing) return { error: '属性头缺少结束分隔线' } as const
  const yaml = tail.slice(0, closing.index).replace(/\r\n?/g, '\n')
  try {
    const document = parseDocument(yaml, { uniqueKeys: true, stringKeys: true })
    const attributes: unknown = document.toJS({ maxAliasCount: 0 })
    if (document.errors.length || document.warnings.length || (attributes !== null && !isMap(document.contents))) {
      return { error: '属性头必须是有效的 YAML 映射' } as const
    }
    return { document, attributes: (attributes ?? Object.create(null)) as Record<string, AttributeValue>, end: opening[0].length + closing.index + closing[0].length, newline: opening[1] || '\n' }
  } catch {
    return { error: '属性头包含无效的 YAML 值或别名' } as const
  }
}

export class Resource {
  readonly attributionLength: number

  constructor(readonly raw: string) {
    const header = inspect(raw)
    this.attributionLength = header && 'end' in header ? header.end : 0
  }

  get attribution(): string { return this.raw.slice(0, this.attributionLength) }
  get content(): string { return this.raw.slice(this.attributionLength) }

  properties() {
    const header = inspect(this.raw)
    return {
      attributes: header && 'attributes' in header ? header.attributes : Object.create(null) as Record<string, AttributeValue>,
      error: header && 'error' in header ? header.error : undefined,
    }
  }

  withContent(content: string): string {
    const header = this.attribution
    if (!header) {
      const parsed = inspect(content)
      if (!parsed || !('end' in parsed)) return content
      // Keep header-shaped editor input in the body across reloads.
      const { newline } = parsed
      return `---${newline}---${newline}${content}`
    }
    if (!content) return header
    const boundary = /[\r\n]$/.test(header) ? header : header + (/\r\n|\n|\r/.exec(header)?.[0] ?? '\n')
    // A leading LF in the body must not complete a CRLF in the header.
    return boundary + (boundary.endsWith('\r') && content.startsWith('\n') ? '\n' : '') + content
  }

  withAttribute(key: string, value: AttributeValue | undefined, path: string): string {
    if (typeof key !== 'string' || !key.length) throw new VfsError('INVALID_FORMAT', '属性名不能为空', path)
    if (value !== undefined) validateValue(value, path)
    const current = inspect(this.raw)
    if (current && 'error' in current) throw new VfsError('INVALID_FORMAT', current.error, path)
    const document = current?.document ?? parseDocument('')
    if (value === undefined && !document.has(key)) return this.raw
    if (value !== undefined && Object.hasOwn(current?.attributes ?? {}, key) && JSON.stringify(current?.attributes[key]) === JSON.stringify(value)) return this.raw
    if (value === undefined) {
      if (isMap(document.contents)) {
        const index = document.contents.items.findIndex(item => isScalar(item.key) && item.key.value === key)
        const removed = document.contents.items[index]?.key
        const comment = isScalar(removed) ? removed.commentBefore : undefined
        const next = document.contents.items[index + 1]?.key
        if (comment && isScalar(next)) next.commentBefore = [comment, next.commentBefore].filter(Boolean).join('\n')
        else if (comment) document.comment = [comment, document.comment].filter(Boolean).join('\n')
      }
      document.delete(key)
    } else {
      if (document.contents && !isMap(document.contents)) {
        const { comment, commentBefore } = document.contents
        document.contents = document.createNode({})
        document.contents.commentBefore = commentBefore
        document.contents.comment = comment
      }
      document.set(key, value)
    }
    visit(document, {
      Scalar(key, node) {
        if (key !== 'key' && typeof node.value === 'string') node.type = Scalar.QUOTE_DOUBLE
      },
    })
    const newline = current?.newline ?? /\r\n|\n|\r/.exec(this.raw)?.[0] ?? '\n'
    const bom = this.raw.startsWith('\uFEFF') ? '\uFEFF' : ''
    const body = current ? this.content : this.raw.slice(bom.length)
    const yaml = document.toString({ defaultKeyType: Scalar.PLAIN, defaultStringType: Scalar.QUOTE_DOUBLE, doubleQuotedAsJSON: true })
    const header = `${bom}---${newline}${yaml.replace(/\n/g, newline)}---${newline}`
    const candidate = header + body
    if (new Resource(candidate).attributionLength !== header.length) {
      throw new VfsError('INVALID_FORMAT', '属性修改改变了正文边界', path)
    }
    return candidate
  }
}

function validateValue(value: unknown, path: string, ancestors = new Set<object>()): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return
  if (typeof value !== 'object' || ancestors.has(value) || (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) {
    throw new VfsError('INVALID_FORMAT', '属性值必须为可序列化的 JSON 值', path)
  }
  ancestors.add(value)
  for (const item of Array.isArray(value) ? value.values() : Object.values(value)) validateValue(item, path, ancestors)
  ancestors.delete(value)
}

export function replaceUnique(raw: string, oldText: string, newText: string, path: string): string {
  if (typeof oldText !== 'string' || !oldText || typeof newText !== 'string') throw new VfsError('INVALID_FORMAT', '替换需要非空的 old_text 和字符串 new_text', path)
  const index = raw.indexOf(oldText)
  if (index < 0) throw new VfsError('MATCH_NOT_FOUND', '当前原文中找不到 old_text', path)
  if (raw.indexOf(oldText, index + 1) >= 0) throw new VfsError('MATCH_AMBIGUOUS', '当前原文中有多处匹配，请提供更多上下文', path)
  return raw.slice(0, index) + newText + raw.slice(index + oldText.length)
}
