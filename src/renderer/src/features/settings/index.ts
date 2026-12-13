import { lazy } from 'react'

export { SettingsNavigation, type SettingsSectionId } from './SettingsNavigation'
export { AppUpdateButton } from './AppUpdateButton'

export const AppSettings = lazy(() => import('./AppSettings'))
