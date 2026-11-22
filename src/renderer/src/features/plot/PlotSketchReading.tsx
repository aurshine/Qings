import type { PlotSketchSummary } from '../../../../shared/app-contracts'
import type { WritingPreferences } from '../../../../shared/manuscript'
import { MarkdownReading } from '../../components/MarkdownReading'
import { usePlotSketch } from './plot-resources'
import { useMemo } from 'react'

export function PlotSketchReading({ rootPath, sketch, preferences, active = true }: { rootPath: string; sketch: PlotSketchSummary; preferences: WritingPreferences; active?: boolean }) {
  const { detail, failed } = usePlotSketch(rootPath, sketch, active)
  const body = useMemo(() => detail?.content ?? '', [detail?.content])
  return detail ? <MarkdownReading content={body ? detail.content : '*这张草图还没有内容。*'} preferences={preferences} />
    : failed ? null : <p role="status">正在加载草图…</p>
}
