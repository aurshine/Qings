import { Button, Input, Select } from '../../components/ui/controls'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { DEFAULT_WRITING_PREFERENCES, WRITING_LAYOUT_LIMITS, type WritingPreferences } from '../../../../shared/manuscript'
import './typography.css'
import { RotateCcw } from 'lucide-react'
import { writingLayoutStyle } from '../../components/writing-layout'
import { WRITING_FONTS } from '../../../../shared/writing-fonts'

function WritingSwitch({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return <Button className="writing-switch" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}>
    <span>{label}</span>
    <span className="writing-switch-track" aria-hidden="true"><span className="writing-switch-thumb" /></span>
  </Button>
}

const sample = [
  '暮色落进巷口时，旧书店的灯亮了。',
  '林远推开门，风铃轻轻一响。柜台上摊着一本书，书页间夹了一封没有邮戳的信。',
  '信封上是他自己的字迹。',
]

export default function TypographySection({ rootPath }: { rootPath: string | null }) {
  const { preferences, patch, ready } = useWritingPreferences(rootPath)
  return <div className="aw-settings-page typography-page">
    <header className="aw-page-heading">
      <h2>排版</h2>
      {rootPath && ready && <Button variant="secondary" onClick={() => patch(DEFAULT_WRITING_PREFERENCES)}>
        <RotateCcw size={14} />恢复默认排版
      </Button>}
    </header>
    {!rootPath ? <p className="aw-text-muted" role="status">请先打开作品</p>
      : !ready ? <p className="aw-text-muted" role="status">正在加载排版…</p>
      : <>
      <section className="aw-settings-card writing-preferences-preview" aria-label="排版实时预览">
        <h3 className="aw-settings-card-title">预览</h3>
        <div className="typography-sample">
          {sample.map((line, index) => <p key={line} style={writingLayoutStyle(line, preferences)}>
            {preferences.showLineNumbers && <span aria-hidden="true">{index + 1}</span>}
            {line}
          </p>)}
        </div>
      </section>
      <div className="typography-controls">
        <section className="aw-settings-card writing-preferences-group" aria-labelledby="writing-preferences-text">
          <h3 className="aw-settings-card-title" id="writing-preferences-text">文字</h3>
          <label>字体<Select aria-label="字体" value={preferences.font} onChange={event => patch({ font: event.target.value as WritingPreferences['font'] })}>{WRITING_FONTS.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}</Select></label>
          <label><span className="writing-preferences-label">字号<span>{preferences.fontSize} px</span></span><Input type="range" aria-label="字号" min="14" max="30" value={preferences.fontSize} onChange={event => patch({ fontSize: +event.target.value })} /></label>
          <label><span className="writing-preferences-label">行距<span>{preferences.lineHeight}</span></span><Input type="range" aria-label="行距" min="1.4" max="2.4" step="0.05" value={preferences.lineHeight} onChange={event => patch({ lineHeight: +event.target.value })} /></label>
          <label><span className="writing-preferences-label">字距<span>{preferences.letterSpacing.toFixed(1)} px</span></span><Input type="range" aria-label="字距" {...WRITING_LAYOUT_LIMITS.letterSpacing} value={preferences.letterSpacing} onChange={event => patch({ letterSpacing: +event.target.value })} /></label>
        </section>
        <section className="aw-settings-card writing-preferences-group" aria-labelledby="writing-preferences-layout">
          <h3 className="aw-settings-card-title" id="writing-preferences-layout">版面</h3>
          <label>编辑区对齐<Select aria-label="编辑区对齐" value={preferences.canvasAlignment} onChange={event => patch({ canvasAlignment: event.target.value as WritingPreferences['canvasAlignment'] })}><option value="left">左对齐</option><option value="center">居中</option></Select></label>
          <label><span className="writing-preferences-label">内容宽度<span>{preferences.documentWidth} px</span></span><Input type="range" aria-label="内容宽度" {...WRITING_LAYOUT_LIMITS.documentWidth} value={preferences.documentWidth} onChange={event => patch({ documentWidth: +event.target.value })} /></label>
        </section>
        <section className="aw-settings-card writing-preferences-group" aria-labelledby="writing-preferences-display">
          <h3 className="aw-settings-card-title" id="writing-preferences-display">显示</h3>
          <WritingSwitch checked={preferences.showLineNumbers} label="显示行号" onChange={checked => patch({ showLineNumbers: checked })} />
          <WritingSwitch checked={preferences.typewriterScroll} label="打字机滚动" onChange={checked => patch({ typewriterScroll: checked })} />
        </section>
      </div>
    </>}
  </div>
}
