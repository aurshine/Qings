import { Button, Input, SegmentedControl } from '../../components/ui/controls'
import React from 'react'
import { Check, ImageUp, Moon, Palette, Sun, WandSparkles } from 'lucide-react'
import { Landscape } from '../../components/Landscape'
import './appearance.css'
import type { AppearanceSectionProps } from './AppSettings'

import { appThemes, backgroundStyle, getAppTheme, themeAttributes, themeVariables } from '../../themes/appThemes'
import { showToast } from '../../utils/toastManager'
import { IMAGE_MIME_EXTENSIONS, MAX_IMAGE_BYTES } from '../../../../shared/image-limits'


const AppearanceSection: React.FC<AppearanceSectionProps> = ({
  settings, onPatch, rootPath,
  bgImage, bgOpacity, bgMode, backgroundSaving, onRematch,
  onBackgroundChange, onBgOpacityChange, onBgModeChange
}) => {
  const activeTheme = getAppTheme(settings.themeId)
  const [filter, setFilter] = React.useState<'all' | 'light' | 'dark'>('all')
  const [dragging, setDragging] = React.useState(false)
  const [matching, setMatching] = React.useState(false)
  const rematch = async () => {
    setMatching(true)
    try { await onRematch() } finally { setMatching(false) }
  }
  const renderThemeCard = (theme: (typeof appThemes)[number]) => {
    const isActive = activeTheme.id === theme.id
    return (
      <Button
        key={theme.id}
        onClick={() => onPatch({ themeId: theme.id })}
        aria-pressed={isActive}
        className="aw-theme-card"
      >
        <div className="aw-theme-preview" aria-hidden="true" {...themeAttributes(theme)} style={themeVariables(theme) as React.CSSProperties}>
          <span className="aw-theme-swatch" />
          <div className="aw-theme-preview-sidebar"><i /><i /><i /></div>
          <div className="aw-theme-preview-page"><i /><i /><i /></div>
        </div>
        <span className="aw-theme-name">{theme.name}{isActive && <Check size={14} aria-hidden="true" />}</span>
      </Button>
    )
  }
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const upload = (file?: File) => {
    if (!file || backgroundSaving) return
    if (!Object.hasOwn(IMAGE_MIME_EXTENSIONS, file.type) || file.size < 1 || file.size > MAX_IMAGE_BYTES) {
      showToast('warning', '请选择 10 MiB 以内的 PNG/JPEG/WebP/GIF 图片')
      return
    }
    if (!rootPath) {
      showToast('warning', '请先打开项目目录，再上传背景图片')
      return
    }

    void onBackgroundChange(file)
  }

  return (
    <div className="aw-settings-page aw-appearance">
      <header className="aw-page-heading">
        <h2>外观设置</h2>
        <span className="aw-current-theme"><i />{activeTheme.name}</span>
      </header>
      <section className="aw-background-section" aria-labelledby="appearance-background-heading"
        data-dragging={dragging || undefined} aria-busy={backgroundSaving}
        onDragOver={event => {
          event.preventDefault()
          if (event.dataTransfer.types.includes('Files') && !backgroundSaving) {
            event.dataTransfer.dropEffect = 'copy'
            setDragging(true)
          }
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={event => {
          event.preventDefault()
          setDragging(false)
          upload(event.dataTransfer.files[0])
        }}>
        <Button className="aw-background-preview" aria-label="选择背景图片" disabled={backgroundSaving} onClick={() => fileInputRef.current?.click()}>
          {bgImage ? <>
            <span className="aw-background-image" style={backgroundStyle(bgImage, bgMode, bgOpacity)} />
            <span className="aw-background-sample" aria-hidden="true">
              <span><i /><i /><i /></span>
              <span><b>文稿</b><i /><i /><i /></span>
            </span>
          </> : <Landscape />}
        </Button>
        <div className="aw-background-options">
          <h3 id="appearance-background-heading">背景自定义</h3>
          <div className="aw-background-actions">
            <Button variant="primary" onClick={() => fileInputRef.current?.click()} disabled={backgroundSaving}>
              <ImageUp size={15} />上传图片
            </Button>
            {bgImage && <>
              <Button variant="secondary" disabled={backgroundSaving || matching} onClick={() => void rematch()}>
                <WandSparkles size={15} />{matching ? '匹配中…' : '重新匹配'}
              </Button>
              <Button disabled={backgroundSaving} onClick={() => void onBackgroundChange(null)}>清除</Button>
            </>}
          </div>
          <Input type="file" ref={fileInputRef} accept={Object.keys(IMAGE_MIME_EXTENSIONS).join(',')} className="hidden"
            onChange={event => { upload(event.target.files?.[0]); event.target.value = '' }} />
          {bgImage && <>
            <div className="aw-fill-mode">
              <span>填充模式</span>
              <SegmentedControl<AppearanceSectionProps['bgMode']> label="填充模式" value={bgMode} onChange={onBgModeChange}
                options={[{ value: 'cover', label: '铺满' }, { value: 'contain', label: '包含' }, { value: 'tile', label: '平铺' }]} />
            </div>
            <label className="aw-opacity">
              背景强度
              <Input type="range" aria-label="背景强度" min="0.3" max="1" step="0.01" value={bgOpacity}
                onChange={event => onBgOpacityChange(Number(event.target.value))} />
              <span>{Math.round(bgOpacity * 100)}%</span>
            </label>
          </>}
        </div>
      </section>
      <section className="aw-theme-section" aria-labelledby="appearance-theme-heading">
        <div className="aw-theme-toolbar">
          <h3 id="appearance-theme-heading"><Palette size={17} />界面主题</h3>
          <SegmentedControl<typeof filter> label="筛选主题" value={filter} onChange={setFilter} options={[
            { value: 'all', label: '全部' }, { value: 'light', label: '浅色', icon: <Sun size={14} /> },
            { value: 'dark', label: '深色', icon: <Moon size={14} /> },
          ]} />
        </div>
        {(['light', 'dark'] as const).map(scheme => (filter === 'all' || scheme === filter) && (
          <div className="aw-theme-group" role="group" key={scheme} aria-label={scheme === 'light' ? '浅色主题' : '深色主题'}>
            <div className="aw-theme-grid">
              {appThemes.filter(theme => theme.scheme === scheme).map(renderThemeCard)}
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}

export default AppearanceSection
