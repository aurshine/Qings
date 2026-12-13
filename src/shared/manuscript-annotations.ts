export const ANNOTATIONS_KEY = 'fiction:annotations'

export interface ManuscriptAnnotation {
  id: string
  path: string
  original: string
  comment: string
  resolved: boolean
  // Positions use CodeMirror's LF-normalized document and UTF-16 offsets.
  from: number
  line: number
  column: number
  quote: string
  detached: boolean
}

export interface AnnotationSnapshot {
  value: ManuscriptAnnotation[]
  version: string
}

export function validAnnotations(value: unknown): value is ManuscriptAnnotation[] {
  const ids = new Set<string>()
  return Array.isArray(value) && value.every(item => {
    if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) return false
    ids.add(item.id)
    return typeof item.path === 'string' && item.path.startsWith('/fiction/') &&
      ['original', 'comment', 'quote'].every(field => typeof item[field] === 'string' && item[field].trim()) &&
      typeof item.resolved === 'boolean' && typeof item.detached === 'boolean' &&
      Number.isSafeInteger(item.from) && item.from >= 0 &&
      Number.isSafeInteger(item.line) && item.line >= 1 &&
      Number.isSafeInteger(item.column) && item.column >= 1
  })
}
