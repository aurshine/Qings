import { useState, type ComponentProps } from 'react'
import type { PlotSketchExplorer, PlotSketchScope } from './PlotSketchExplorer'
import type { PlotSketchWorkspace } from './PlotSketchWorkspace'
import type { PlotSketchReader } from './PlotSketchReader'
import { usePlotLibrary } from './plot-library-store'

export function usePlotNavigation(root: string | null, loaded: boolean, isCurrent: () => boolean): {
  explorer: ComponentProps<typeof PlotSketchExplorer>
  workspace: Pick<ComponentProps<typeof PlotSketchWorkspace>, 'rootPath' | 'library' | 'scope' | 'selectedSketchId' | 'onSketchSelect'>
  reader: Pick<ComponentProps<typeof PlotSketchReader>, 'rootPath' | 'library'>
  reset: () => void
} {
  const [scope, setScope] = useState<PlotSketchScope>({ kind: 'all' })
  const [selectedSketchId, setSelectedSketchId] = useState<string | null>(null)
  const library = usePlotLibrary(root, loaded)
  const reader = { rootPath: root ?? '', library }
  const onSketchSelect = (id: string | null) => { if (isCurrent()) setSelectedSketchId(id) }
  return {
    explorer: { ...reader, scope, onSketchSelect, onScopeChange: next => { if (isCurrent()) setScope(next) } },
    workspace: { ...reader, scope, selectedSketchId, onSketchSelect },
    reader,
    reset: () => { setSelectedSketchId(null); setScope({ kind: 'all' }) },
  }
}
