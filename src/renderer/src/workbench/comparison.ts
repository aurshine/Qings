import { createContext, type RefObject } from 'react'
import type { EditorView } from '@codemirror/view'

export type ComparisonTurns = Array<{ id: string; number: number }>

export interface ComparisonDraft {
  content: string
  busy: boolean
  conflict: boolean
  status: string
  view?: RefObject<EditorView | null>
  change: (content: string) => void
  setComposing: (value: boolean) => void
  flush: () => Promise<boolean>
}

export const ComparisonContext = createContext<{
  open: (path: string) => Promise<boolean>
  draft: (path: string) => ComparisonDraft | undefined
} | null>(null)
