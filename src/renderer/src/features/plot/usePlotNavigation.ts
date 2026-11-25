import { useRef, useState, type ComponentProps } from 'react'
import type { PlotSketchExplorer, PlotSketchScope } from './PlotSketchExplorer'
import type { PlotSketchWorkspace } from './PlotSketchWorkspace'
import type { PlotSketchReader } from './PlotSketchReader'
import { usePlotLibrary } from './plot-library-store'

export interface PlotSketchSelection { id: string; editorId: number }

export function usePlotNavigation(root: string | null, loaded: boolean, isCurrent: () => boolean): {
  explorer: ComponentProps<typeof PlotSketchExplorer>
  workspace: Pick<ComponentProps<typeof PlotSketchWorkspace>, 'rootPath' | 'library' | 'scope' | 'selection' | 'onSketchSelect' | 'onSketchRename'>
  reader: Pick<ComponentProps<typeof PlotSketchReader>, 'rootPath' | 'library'>
  reset: () => void
} {
  const [scope, setScope] = useState<PlotSketchScope>({ kind: 'all' })
  const [selection, setSelection] = useState<PlotSketchSelection | null>(null)
  const nextEditorId = useRef(0)
  const library = usePlotLibrary(root, loaded)
  const reader = { rootPath: root ?? '', library }
  const onSketchSelect = (id: string | null) => {
    if (!isCurrent()) return
    const next = id === null ? null : { id, editorId: ++nextEditorId.current }
    setSelection(current => current?.id === id ? current : next)
  }
  const onSketchRename = (previous: string, id: string) => {
    if (isCurrent()) setSelection(current => current?.id === previous ? { ...current, id } : current)
  }
  return {
    explorer: { ...reader, scope, onSketchSelect, onScopeChange: next => { if (isCurrent()) setScope(next) } },
    workspace: { ...reader, scope, selection, onSketchSelect, onSketchRename },
    reader,
    reset: () => { setSelection(null); setScope({ kind: 'all' }) },
  }
}
