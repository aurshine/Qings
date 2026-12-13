import { Button, Input, SegmentedControl, SettingsSwitch } from '../../components/ui/controls'
import React from 'react'
import { Check, ChevronDown, ImageUp, Moon, Palette, Sun, WandSparkles } from 'lucide-react'
import { Landscape } from '../../components/Landscape'
import './appearance.css'
import type { AppearanceSectionProps } from './AppSettings'

import { appThemes, backgroundPresets, centeredCrop, getAppTheme, themeAttributes, themeVariables } from '../../themes/appThemes'
import { showToast } from '../../utils/toastManager'
import BackgroundPreview from './BackgroundPreview'
import { BACKGROUND_LIMITS } from '../../../../shared/project-ui-state'
import { IMAGE_MIME_EXTENSIONS, MAX_IMAGE_BYTES } from '../../../../shared/image-limits'


const AppearanceSection: React.FC<AppearanceSectionProps> = ({
  settings, onPatch, rootPath,
  bgImage, background, backgroundSaving, onRematch,
  onBackgroundChange, onBackgroundPatch: patch
}) => {
  const activeTheme = getAppTheme(settings.themeId)
  const [filter, setFilter] = React.useState<'all' | 'light' | 'dark'>('all')
  const [dragging, setDragging] = React.useState(false)
  const [matching, setMatching] = React.useState(false)
  const [expanded, setExpanded] = React.useState(false)
  const range = (key: 'bgOpacity' | 'glassTransparency' | 'glassBlur' | 'bgZoom', label: string) => {
    const [min, max] = BACKGROUND_LIMITS[key]
    const fraction = key === 'bgOpacity' || key === 'bgZoom'
    const value = Math.round(background[key] * (fraction ? 100 : 1)) + (key === 'glassBlur' ? ' px' : '%')
    return <label className="aw-opacity">
      {label}
      <Input type="range" aria-label={label} aria-valuetext={value} min={min} max={max} step={fraction ? 0.01 : 1}
        value={background[key]} onChange={event => patch({ [key]: event.target.valueAsNumber })} />
      <span>{value}</span>
    </label>
  }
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
        {bgImage ? <div className="aw-preview-frame">
          <BackgroundPreview image={bgImage} background={background} onChoose={() => fileInputRef.current?.click()}
            positioning={expanded && background.bgMode === 'cover'} onPatch={patch} />
        </div> : <Button className="aw-background-preview" aria-label="选择背景图片" disabled={backgroundSaving}
          onClick={() => fileInputRef.current?.click()}><Landscape /></Button>}
        <div className="aw-background-options">
          <h3 id="appearance-background-heading">背景自定义</h3>
          <div className="aw-background-actions">
            <Button variant="primary" onClick={() => fileInputRef.current?.click()} disabled={backgroundSaving}>
              <ImageUp size={15} />上传图片
            </Button>
            {bgImage && <Button disabled={backgroundSaving} onClick={() => { setExpanded(false); void onBackgroundChange(null) }}>清除</Button>}
          </div>
          <Input type="file" ref={fileInputRef} accept={Object.keys(IMAGE_MIME_EXTENSIONS).join(',')} className="hidden"
            onChange={event => { upload(event.target.files?.[0]); event.target.value = '' }} />
          {rootPath && <SettingsSwitch label="主题跟随背景" checked={background.followBackground} disabled={backgroundSaving}
            onChange={followBackground => {
              patch({ followBackground })
              if (followBackground && bgImage) void rematch()
            }} />}
          {bgImage &&
            <div className="aw-effect-row">
              <div className="aw-segmented" role="group" aria-label="显示效果">
                {Object.entries(backgroundPresets).map(([label, preset]) =>
                  <Button key={label} aria-pressed={background.bgOpacity === preset.bgOpacity &&
                    background.glassTransparency === preset.glassTransparency && background.glassBlur === preset.glassBlur}
                    onClick={() => patch(preset)}>{label}</Button>)}
              </div>
              <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                细调<ChevronDown size={14} />
              </Button>
            </div>
          }
        </div>
        {bgImage && expanded && <div className="aw-fine-settings">
          <div>
            {range('bgOpacity', '背景强度')}
            {range('glassTransparency', '界面透明度')}
            {range('glassBlur', '背景模糊')}
            <Button variant="secondary" disabled={backgroundSaving || matching} onClick={() => void rematch()}>
              <WandSparkles size={15} />{matching ? '匹配中…' : '重新匹配'}
            </Button>
          </div>
          <div>
            <div className="aw-fill-mode">
              <span>填充模式</span>
              <SegmentedControl<typeof background.bgMode> label="填充模式" value={background.bgMode} onChange={bgMode => patch({ bgMode })}
                options={[{ value: 'cover', label: '铺满' }, { value: 'contain', label: '包含' }, { value: 'tile', label: '平铺' }]} />
            </div>
            {background.bgMode === 'cover' && <>
              {range('bgZoom', '图片缩放')}
              <Button variant="secondary" onClick={() => patch(centeredCrop)}>恢复居中</Button>
            </>}
          </div>
        </div>}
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
