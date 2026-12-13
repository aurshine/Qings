import { Palette, SlidersHorizontal, Bot, ChartNoAxesCombined, Info } from 'lucide-react'
import { Button } from '../../components/ui/controls'

const sections = [
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'typography', label: '排版', icon: SlidersHorizontal },
  { id: 'ai', label: 'AI', icon: Bot },
  { id: 'usage', label: 'Token 用量', icon: ChartNoAxesCombined },
  { id: 'about', label: '关于', icon: Info },
] as const

export type SettingsSectionId = typeof sections[number]['id']

export function SettingsNavigation({ activeSectionId, onSelect }: {
  activeSectionId: SettingsSectionId
  onSelect: (id: SettingsSectionId) => void
}) {
  return <>
    <header className="aw-settings-header">
      <h1>设置</h1>
    </header>
    <nav className="aw-settings-categories aw-settings-nav" aria-label="设置分类">
      {sections.map(item => <Button
        key={item.id}
        onClick={() => onSelect(item.id)}
        aria-current={activeSectionId === item.id ? 'page' : undefined}
      >
        <item.icon size={15} aria-hidden="true" />
        <span className="font-medium">{item.label}</span>
      </Button>)}
    </nav>
  </>
}
