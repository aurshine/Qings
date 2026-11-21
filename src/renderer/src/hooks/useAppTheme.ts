import { useLayoutEffect } from 'react'
import { applyAppTheme } from '../themes/appThemes'

export function useAppTheme(themeId: string) {
  useLayoutEffect(() => { applyAppTheme(themeId) }, [themeId])
}
