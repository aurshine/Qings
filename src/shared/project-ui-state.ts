import type { WritingPreferences } from './manuscript'

export interface PersistedEditorViewState {
  state: unknown
  updatedAt: number
}

export interface ProjectUIState {
  appearance?: { themeId?: string; bgOpacity?: number; bgMode?: 'cover' | 'contain' | 'tile' }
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
