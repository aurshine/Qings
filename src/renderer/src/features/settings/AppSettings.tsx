import type { AppSettingsState } from '../../global'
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
  bgOpacity: number
  bgMode: 'cover' | 'contain' | 'tile'
  backgroundSaving: boolean
  onRematch: () => Promise<void>
  onBackgroundChange: (file: File | null) => Promise<void>
  onBgOpacityChange: (opacity: number) => void
  onBgModeChange: (mode: 'cover' | 'contain' | 'tile') => void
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
