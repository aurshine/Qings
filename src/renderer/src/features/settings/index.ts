import { lazy } from 'react'

export { SettingsNavigation, type SettingsSectionId } from './SettingsNavigation'
export { AppUpdateButton, AppUpdateNotice } from './AppUpdateNotice'

export const AppSettings = lazy(() => import('./AppSettings'))
