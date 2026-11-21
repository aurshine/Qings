// Display-only policy shared by current native tool events and the renderer.
const TOOL_DETAIL_PREVIEW_CHARS = 240
const TOOL_DETAIL_LIST_LIMIT = 20
const toolTextLength = (text: string) => text.replace(/\s/g, '').length
const OMITTED_FIELDS = new Set(['ok', 'digest', 'sha256', 'createdAt', 'updatedAt', 'updated_at', 'modified_at', 'absolutePath'])
const BODY_FIELDS = new Set(['content', 'information', 'text', 'systemPrompt', 'old_text', 'description', 'describe', 'content_preview', 'information_preview', 'excerpt'])
const READ_TOOLS = new Set(['read'])
const RESOURCE_LIST_FIELDS = new Set(['items', 'entries', 'hits', 'errors', 'completed_changes'])

/** Native details retain the complete receipt; renderer transport uses its projection. */
export function toolDisplayDetails(details: unknown): unknown {
  if (details && typeof details === 'object' && 'receipt' in details && 'display' in details) return details.display
  return details
}

export function compactToolDetails(toolName: string, value: unknown): unknown {
  if (!value || typeof value !== 'object') return typeof value === 'string' && value.length > TOOL_DETAIL_PREVIEW_CHARS
    ? { preview: value.slice(0, TOOL_DETAIL_PREVIEW_CHARS) + '…', word_count: toolTextLength(value), preview_truncated: true } : value
  if (Array.isArray(value)) return value.slice(0, TOOL_DETAIL_LIST_LIMIT).map(item => compactToolDetails(toolName, item))
  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    if (OMITTED_FIELDS.has(key) || item === undefined) continue
    if (typeof item === 'string' && (BODY_FIELDS.has(key) || (item.length > TOOL_DETAIL_PREVIEW_CHARS && !['query', 'path', 'error', 'question'].includes(key)))) {
      if (READ_TOOLS.has(toolName) && ['content', 'information', 'text', 'systemPrompt'].includes(key)) {
        result[`${key}_word_count`] = toolTextLength(item)
        if (key === 'content') result.content_line_count = item === '' ? 0 : (item.match(/[^\n]*\n|[^\n]+$/g)?.length ?? 0)
        result[`${key}_preview`] = item.slice(0, TOOL_DETAIL_PREVIEW_CHARS)
        result[`${key}_preview_truncated`] = item.length > TOOL_DETAIL_PREVIEW_CHARS
      } else {
        result[key] = item.slice(0, TOOL_DETAIL_PREVIEW_CHARS) + (item.length > TOOL_DETAIL_PREVIEW_CHARS ? '…' : '')
        if (item.length > TOOL_DETAIL_PREVIEW_CHARS) {
          result[`${key}_word_count`] = toolTextLength(item)
          result[`${key}_preview_truncated`] = true
        }
      }
    } else if (Array.isArray(item)) {
      const keepAll = RESOURCE_LIST_FIELDS.has(key)
      result[key] = (keepAll ? item : item.slice(0, TOOL_DETAIL_LIST_LIMIT)).map(entry => compactToolDetails(toolName, entry))
      if (!keepAll && item.length > TOOL_DETAIL_LIST_LIMIT) result[`${key}_more`] = item.length - TOOL_DETAIL_LIST_LIMIT
    } else {
      result[key] = item && typeof item === 'object' ? compactToolDetails(toolName, item) : item
    }
  }
  return result
}
