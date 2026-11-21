import { Button, Input, Select } from '../../components/ui/controls'
import React from 'react'
import { Check, Moon, Palette, Sun } from 'lucide-react'
import type { AppearanceSectionProps } from './AppSettings'

import { appThemes, getAppTheme, themeAttributes, themeVariables } from '../../themes/appThemes'
import { showToast } from '../../utils/toastManager'
import { IMAGE_MIME_EXTENSIONS, MAX_IMAGE_BYTES } from '../../../../shared/image-limits'


const AppearanceSection: React.FC<AppearanceSectionProps> = ({
  settings, onPatch, rootPath,
  bgImage, bgOpacity, bgMode, backgroundSaving,
  onBackgroundChange, onBgOpacityChange, onBgModeChange
}) => {
  const activeTheme = getAppTheme(settings.themeId)
  const lightThemes = React.useMemo(() => appThemes.filter((theme) => theme.scheme === 'light'), [])
  const darkThemes = React.useMemo(() => appThemes.filter((theme) => theme.scheme === 'dark'), [])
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
          <div className="aw-theme-preview-sidebar"><i /><i /><i /></div>
          <div className="aw-theme-preview-page"><i /><i /><i /></div>
        </div>
        <span className="aw-theme-name">{theme.name}{isActive && <Check size={14} aria-hidden="true" />}</span>
      </Button>
    )
  }
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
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
    <div className="aw-settings-page">
      <header className="aw-page-heading"><h2>外观设置</h2></header>

      {/* 主题选择区域 */}
      <section className="aw-theme-section" aria-labelledby="appearance-theme-heading">
        <h3 id="appearance-theme-heading" className="aw-appearance-section-heading">
          <Palette size={15} aria-hidden="true" />
          <span>界面主题</span>
        </h3>
        <div className="aw-theme-groups">
          <div className="aw-theme-group" role="group" aria-labelledby="appearance-theme-light-heading">
            <h4 id="appearance-theme-light-heading" className="aw-theme-group-heading">
              <Sun size={14} aria-hidden="true" />
              <span>浅色</span>
            </h4>
            <div className="aw-theme-grid">
              {lightThemes.map(renderThemeCard)}
            </div>
          </div>
          <div className="aw-theme-group" role="group" aria-labelledby="appearance-theme-dark-heading">
            <h4 id="appearance-theme-dark-heading" className="aw-theme-group-heading">
              <Moon size={14} aria-hidden="true" />
              <span>深色</span>
            </h4>
            <div className="aw-theme-grid">
              {darkThemes.map(renderThemeCard)}
            </div>
          </div>
        </div>
      </section>

      {/* 背景图片区域 */}
      <section className="aw-background-section" aria-labelledby="appearance-background-heading">
        <div className="aw-settings-card-head">
          <div className="min-w-0">
            <h3 id="appearance-background-heading" className="aw-settings-card-title">背景自定义</h3>
            <p className="aw-settings-card-description">为当前作品铺一层画面；界面表面会随主题与透明度自动适配。</p>
          </div>
        </div>
        <div className="aw-background-row">
          <div className="aw-background-preview">
            {bgImage ? (
              <img src={bgImage} alt="当前背景" />
            ) : (
              <span>无背景图片</span>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="aw-background-actions">
              <Button variant="primary"
                onClick={() => fileInputRef.current?.click()}
                disabled={backgroundSaving}
                className="px-4"
              >
                上传图片
              </Button>
              {bgImage && (
                <Button variant="danger" disabled={backgroundSaving} onClick={() => void onBackgroundChange(null)}>
                  清除
                </Button>
              )}
            </div>
            <p className="aw-background-meta">PNG/JPEG/WebP/GIF，最多 10 MiB；边长最多 8192，总像素最多 32 Mi</p>
            <Input
              type="file"
              ref={fileInputRef}
              onChange={handleUpload}
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
            />
          </div>
        </div>

        {bgImage && (
          <div className="aw-background-controls">
            <div className="aw-background-control">
              <label>背景透明度 ({Math.round(bgOpacity * 100)}%)</label>
              <Input
                type="range"
                min="0.3"
                max="1"
                step="0.1"
                value={bgOpacity}
                onChange={(e) => onBgOpacityChange(parseFloat(e.target.value))}
                className="w-full"
              />
              <div className="aw-background-scale"><span>低 · 界面更实</span><span>高 · 画面更清晰</span></div>
            </div>

            <div className="aw-background-control">
              <label>填充模式</label>
              <Select
                value={bgMode}
                onChange={(e) => onBgModeChange(e.target.value as AppearanceSectionProps['bgMode'])}
                className="block w-full"
              >
                <option value="cover">铺满 (Cover)</option>
                <option value="contain">包含 (Contain)</option>
                <option value="tile">平铺 (Tile)</option>
              </Select>
              <div className="aw-background-scale"><span>铺满会裁切边缘</span><span>平铺保留原始尺寸</span></div>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

export default AppearanceSection
