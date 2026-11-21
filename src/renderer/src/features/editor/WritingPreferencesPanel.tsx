import React from 'react'
import { Button, Input, Select } from '../../components/ui/controls'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { DEFAULT_WRITING_PREFERENCES, WRITING_LAYOUT_LIMITS, type WritingPreferences } from '../../../../shared/manuscript'
import './writing-preferences-panel.css'
import { RotateCcw } from 'lucide-react'
import { writingLayoutStyle } from '../../components/writing-layout'
import { WRITING_FONTS, writingFont } from '../../../../shared/writing-fonts'

function WritingSwitch({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return <Button className="writing-switch" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}>
    <span>{label}</span>
    <span className="writing-switch-track" aria-hidden="true"><span className="writing-switch-thumb" /></span>
  </Button>
}

export function WritingPreferencesPanel({ rootPath }: { rootPath: string | null }) {
  const { preferences, patch } = useWritingPreferences(rootPath)
  return <section className="writing-preferences-panel" aria-label="作品排版设置">
    <div className="writing-preferences-content">
      <div className="writing-preferences-preview" aria-label="排版实时预览">
        <span className="writing-preferences-preview-label">预览</span>
        <p style={writingLayoutStyle('', preferences)}>风穿过书页，故事慢慢展开。<br />每一行，都有自己的节奏。</p>
      </div>
      <section className="writing-preferences-group" aria-labelledby="writing-preferences-text">
        <h2 id="writing-preferences-text">文字</h2>
        <label>字体<Select aria-describedby="writing-font-description" value={preferences.font} onChange={event => patch({ font: event.target.value as WritingPreferences['font'] })}>{WRITING_FONTS.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}</Select></label>
        <p id="writing-font-description" className="writing-preferences-hint">{writingFont(preferences.font).description}</p>
        <label><span className="writing-preferences-label">字号<span>{preferences.fontSize} px</span></span><Input type="range" aria-label="字号" min="14" max="30" value={preferences.fontSize} onChange={event => patch({ fontSize: +event.target.value })} /></label>
        <label><span className="writing-preferences-label">行距<span>{preferences.lineHeight}</span></span><Input type="range" aria-label="行距" min="1.4" max="2.4" step="0.05" value={preferences.lineHeight} onChange={event => patch({ lineHeight: +event.target.value })} /></label>
        <label><span className="writing-preferences-label">字距<span>{preferences.letterSpacing.toFixed(1)} px</span></span><Input type="range" aria-label="字距" {...WRITING_LAYOUT_LIMITS.letterSpacing} value={preferences.letterSpacing} onChange={event => patch({ letterSpacing: +event.target.value })} /></label>
      </section>
      <section className="writing-preferences-group" aria-labelledby="writing-preferences-layout">
        <h2 id="writing-preferences-layout">版面</h2>
        <label>编辑区对齐<Select aria-label="编辑区对齐" value={preferences.canvasAlignment} onChange={event => patch({ canvasAlignment: event.target.value as WritingPreferences['canvasAlignment'] })}><option value="left">左对齐</option><option value="center">居中</option></Select></label>
        <label><span className="writing-preferences-label">内容宽度<span>{preferences.documentWidth} px</span></span><Input type="range" aria-label="内容宽度" {...WRITING_LAYOUT_LIMITS.documentWidth} value={preferences.documentWidth} onChange={event => patch({ documentWidth: +event.target.value })} /></label>
        <p className="writing-preferences-hint">空间不足时自动适应窗口。正文收起右栏后铺满可用区域，展开后恢复设定宽度。</p>
      </section>
      <section className="writing-preferences-group" aria-labelledby="writing-preferences-display">
        <h2 id="writing-preferences-display">显示</h2>
        <WritingSwitch checked={preferences.showLineNumbers} label="显示行号" onChange={checked => patch({ showLineNumbers: checked })} />
        <WritingSwitch checked={preferences.typewriterScroll} label="打字机滚动" onChange={checked => patch({ typewriterScroll: checked })} />
      </section>
      <Button className="writing-preferences-reset" onClick={() => patch(DEFAULT_WRITING_PREFERENCES)}><RotateCcw size={14} />恢复默认排版</Button>
    </div>
  </section>
}
