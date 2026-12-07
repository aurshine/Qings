import type { WritingFont } from './writing-fonts'
import { RESOURCE_BYTE_LIMITS } from './resource-limits'

export interface ManuscriptSnapshot { content: string; digest: string }
export type ManuscriptRefresh = { status: 'unchanged' | 'missing' } | (ManuscriptSnapshot & { status: 'updated' })
export interface ManuscriptDraft { content: string; digest: string; baseline?: string; baselineRef?: string; editRevision?: number }
export const MAX_MANUSCRIPT_BYTES = RESOURCE_BYTE_LIMITS.fiction
export interface ManuscriptSearchResult { path: string; line: number; text: string }
export interface ManuscriptSearchResponse { results: ManuscriptSearchResult[]; complete: boolean }
export interface ProjectWritingStatistics { total: number; files: Record<string, number> }
export const WRITING_LAYOUT_LIMITS = {
  letterSpacing: { min: 0, max: 3, step: 0.1 },
  documentWidth: { min: 640, max: 1200, step: 20 },
} as const
export interface WritingPreferences { fontSize: number; lineHeight: number; letterSpacing: number; documentWidth: number; font: WritingFont; showLineNumbers: boolean; canvasAlignment: 'left' | 'center'; typewriterScroll: boolean }
export const DEFAULT_WRITING_PREFERENCES: WritingPreferences = { fontSize: 19, lineHeight: 1.85, letterSpacing: 0, documentWidth: 960, font: 'serif', showLineNumbers: true, canvasAlignment: 'left', typewriterScroll: false }
