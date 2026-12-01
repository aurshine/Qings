import type { ToolPayload } from '../../../../shared/tool-result'

function attribute(value: unknown): string {
  const text = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Omitted content lists a resource; empty content represents a read empty body. */
export function create_tag(tagName: string, attr: ToolPayload, content?: string): string {
  const fields = Object.entries(attr).filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}="${attribute(value)}"`).join('')
  return `<${tagName}${fields}>${content === undefined ? '' : content + `</${tagName}>`}`
}
