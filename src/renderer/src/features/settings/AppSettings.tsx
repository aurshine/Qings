import type { AppSettingsState } from '../../global'
import type { BackgroundPreferences } from '../../../../shared/project-ui-state'
import AppearanceSection from './AppearanceSection'
import TypographySection from './TypographySection'
import AISection from './AISection'
import AboutSection from './AboutSection'
import UsageSection from './UsageSection'
import type { SettingsSectionId } from './SettingsNavigation'

export interface SectionProps {
  settings: AppSettingsState
  onPatch: (patch: Partial<AppSettingsState>) => void
  rootPath: string | null
}

export interface AppearanceSectionProps extends SectionProps {
  bgImage: string | null
  background: BackgroundPreferences
  backgroundSaving: boolean
  onRematch: () => Promise<void>
  onBackgroundChange: (file: File | null) => Promise<void>
  onBackgroundPatch: (patch: Partial<BackgroundPreferences>) => void
}

interface AppSettingsProps extends AppearanceSectionProps {
  activeSectionId: SettingsSectionId
}

function AppSettings({ activeSectionId, ...props }: AppSettingsProps) {
  const { settings, onPatch, rootPath } = props
  return (
    <div key={activeSectionId} className="aw-settings-content h-full overflow-y-auto">
      {activeSectionId === 'appearance' ? (
        <AppearanceSection {...props} />
      ) : activeSectionId === 'typography' ? (
        <TypographySection rootPath={rootPath} />
      ) : activeSectionId === 'ai' ? (
        <AISection
          settings={settings}
          onPatch={onPatch}
          rootPath={rootPath}
        />
      ) : activeSectionId === 'usage' ? (
        <UsageSection
          settings={settings}
          onPatch={onPatch}
          rootPath={rootPath}
        />
      ) : <AboutSection settings={settings} onPatch={onPatch} rootPath={rootPath} />}
    </div>
  )
}

export default AppSettings
