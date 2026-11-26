import { lazy } from 'react'

export { default as FileExplorer } from './FileExplorer'
export { WritingPreferencesPanel } from './WritingPreferencesPanel'
export { useManuscript } from './useManuscript'

export const WritingWorkspace = lazy(() => import('./WritingWorkspace').then(module => ({ default: module.WritingWorkspace })))

export { BackstageReader } from './BackstageReader'
