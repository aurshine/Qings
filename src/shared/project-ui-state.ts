import type { WritingPreferences } from './manuscript'

export interface PersistedEditorViewState {
  state: unknown
  updatedAt: number
}

export interface BackgroundPreferences {
  bgMode: 'cover' | 'contain' | 'tile'
  bgOpacity: number
  glassTransparency: number
  glassBlur: number
  followBackground: boolean
  bgZoom: number
  bgX: number
  bgY: number
}

export const BACKGROUND_LIMITS = {
  bgOpacity: [0.3, 1],
  glassTransparency: [0, 100],
  glassBlur: [0, 24],
  bgZoom: [1, 3],
  position: [0, 100],
} as const

export interface ProjectUIState {
  appearance?: { themeId?: string } & Partial<BackgroundPreferences>
  writingPreferences?: Partial<WritingPreferences>
  /** Editor positions keyed by the current VFS document address. */
  editorViewStates?: Record<string, PersistedEditorViewState>
  lastActiveFile?: string
  lastBackstageFile?: string
  lastMemoryFile?: string
  chatModel?: { model: string; provider: string }
}


/** Object preferences merge by field; document text and view dictionaries replace. */
export function mergeProjectUIState(current: ProjectUIState, patch: ProjectUIState): ProjectUIState {
  return {
    ...current, ...patch,
    ...(patch.appearance ? { appearance: { ...current.appearance, ...patch.appearance } } : {}),
    ...(patch.writingPreferences ? { writingPreferences: { ...current.writingPreferences, ...patch.writingPreferences } } : {}),
  }
}
