import type { ChatToolTextPage } from './app-contracts'
import type { ToolResultDetails } from './tool-result'

// Display-only policy shared by current native tool events and the renderer.
const TOOL_DETAIL_PREVIEW_CHARS = 240
const TOOL_DETAIL_LIST_LIMIT = 20
const toolTextLength = (text: string) => text.replace(/\s/g, '').length
const OMITTED_FIELDS = new Set(['ok', 'digest', 'sha256', 'createdAt', 'updatedAt', 'updated_at', 'modified_at', 'absolutePath'])
const BODY_FIELDS = new Set(['content', 'information', 'text', 'systemPrompt', 'old_text', 'description', 'describe', 'content_preview', 'information_preview', 'excerpt'])
const RESOURCE_LIST_FIELDS = new Set(['items', 'entries', 'hits', 'errors', 'completed_changes'])
export const TOOL_TEXT_PAGE_CHARS = 8_000
const READ_CALL_PREVIEW_CHARS = 48_000

export function toolTextPage(value: string, offset: number): ChatToolTextPage {
  const end = offset + TOOL_TEXT_PAGE_CHARS
  return { text: value.slice(offset, end), nextOffset: end < value.length ? end : null }
}

/** Native details retain the complete receipt; renderer transport uses its projection. */
export function toolDisplayDetails(details: unknown): unknown {
  if (details && typeof details === 'object' && 'receipt' in details && 'display' in details) {
    const { receipt, display } = details as ToolResultDetails
    if (receipt?.ok && receipt.tool_name === 'subagent') return { agent: receipt.data.agent, report: receipt.data.report }
    return display
  }
  return details
}

export function compactToolDetails(toolName: string, value: unknown): unknown {
  const readBudget = { remaining: READ_CALL_PREVIEW_CHARS }
  return compactDetails(toolName, value, readBudget)
}

function compactDetails(toolName: string, value: unknown, readBudget: { remaining: number }): unknown {
  if (!value || typeof value !== 'object') return typeof value === 'string' && value.length > TOOL_DETAIL_PREVIEW_CHARS
    ? { preview: value.slice(0, TOOL_DETAIL_PREVIEW_CHARS) + '…', word_count: toolTextLength(value), preview_truncated: true } : value
  if (Array.isArray(value)) return value.slice(0, TOOL_DETAIL_LIST_LIMIT).map(item => compactDetails(toolName, item, readBudget))
  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    if (OMITTED_FIELDS.has(key) || item === undefined) continue
    if (toolName === 'search' && key === 'message' && typeof source.code === 'string') {
      result[key] = item
      continue
    }
    if (typeof item === 'string' && (BODY_FIELDS.has(key) || (item.length > TOOL_DETAIL_PREVIEW_CHARS && !['query', 'path', 'error', 'question'].includes(key)))) {
      if (toolName === 'read' && ['content', 'information', 'text', 'systemPrompt'].includes(key)) {
        const limit = Math.min(TOOL_TEXT_PAGE_CHARS, readBudget.remaining)
        result[`${key}_word_count`] = toolTextLength(item)
        if (key === 'content') result.content_line_count = item === '' ? 0 : (item.match(/[^\n]*\n|[^\n]+$/g)?.length ?? 0)
        result[`${key}_preview`] = item.slice(0, limit)
        result[`${key}_preview_truncated`] = item.length > limit
        readBudget.remaining -= Math.min(item.length, limit)
      } else if (toolName === 'search' && key === 'text') {
        const match = source.match as { start?: number; length?: number } | undefined
        const start = item.length > TOOL_DETAIL_PREVIEW_CHARS ? Math.max(0, (match?.start ?? 0) - 56) : 0
        const end = start + TOOL_DETAIL_PREVIEW_CHARS
        result[key] = (start ? '…' : '') + item.slice(start, end) + (item.length > end ? '…' : '')
        if (match?.start !== undefined) result.match = { start: match.start - start + (start ? 1 : 0), length: Math.min(match.length ?? 0, end - match.start) }
        if (item.length > TOOL_DETAIL_PREVIEW_CHARS) result.text_preview_truncated = true
      } else {
        result[key] = item.slice(0, TOOL_DETAIL_PREVIEW_CHARS) + (item.length > TOOL_DETAIL_PREVIEW_CHARS ? '…' : '')
        if (item.length > TOOL_DETAIL_PREVIEW_CHARS) {
          result[`${key}_word_count`] = toolTextLength(item)
          result[`${key}_preview_truncated`] = true
        }
      }
    } else if (toolName === 'search' && key === 'match') {
      continue // The text projection adjusts the range for excerpts.
    } else if (Array.isArray(item)) {
      const keepAll = RESOURCE_LIST_FIELDS.has(key)
      result[key] = (keepAll ? item : item.slice(0, TOOL_DETAIL_LIST_LIMIT)).map(entry => compactDetails(toolName, entry, readBudget))
      if (!keepAll && item.length > TOOL_DETAIL_LIST_LIMIT) result[`${key}_more`] = item.length - TOOL_DETAIL_LIST_LIMIT
    } else {
      result[key] = item && typeof item === 'object' ? compactDetails(toolName, item, readBudget) : item
    }
  }
  return result
}
