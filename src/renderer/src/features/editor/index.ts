import { lazy } from 'react'

export { default as FileExplorer, type ExplorerActions } from './FileExplorer'
export { useManuscript } from './useManuscript'
export type { DocumentJump } from './WritingWorkspace'

export const WritingWorkspace = lazy(() => import('./WritingWorkspace').then(module => ({ default: module.WritingWorkspace })))

export { AnnotationPanel } from './AnnotationPanel'
export { useAnnotations } from './useAnnotations'
export { BackstageReader } from './BackstageReader'
