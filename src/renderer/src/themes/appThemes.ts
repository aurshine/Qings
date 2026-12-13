import { APP_THEMES, DEFAULT_APP_THEME_ID, isAppThemeId, type AppThemeDefinition } from '../../../shared/app-themes'
import type { BackgroundPreferences } from '../../../shared/project-ui-state'

function colorLuminance(color: string): number {
  const hex = color.match(/^#([0-9a-f]{6})$/i)?.[1]
  if (!hex) return 0
  const channels = [0, 2, 4].map(offset => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function getContrastColor(color: string): string {
  const luminance = colorLuminance(color)
  return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF'
}

function readableAccent(color: string, background: string, foreground: string): string {
  const bg = colorLuminance(background)
  const channels = (hex: string) => [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16))
  const fg = colorLuminance(foreground)
  const fallback = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5 ? foreground : getContrastColor(background)
  const original = channels(color), target = channels(fallback)
  for (let step = 0; step <= 100; step += 1) {
    const mixed = '#' + original.map((value, index) => Math.round(value + (target[index] - value) * step / 100).toString(16).padStart(2, '0')).join('')
    const luminance = colorLuminance(mixed)
    if ((Math.max(bg, luminance) + 0.05) / (Math.min(bg, luminance) + 0.05) >= 4.5) return mixed
  }
  return fallback
}

function mutedText(foreground: string, background: string, weight: number): string {
  return readableAccent(mixHex(background, foreground, weight), background, foreground)
}

function mixHex(base: string, tint: string, tintWeight: number): string {
  return '#' + [1, 3, 5].map(offset => Math.round(
    Number.parseInt(tint.slice(offset, offset + 2), 16) * tintWeight +
    Number.parseInt(base.slice(offset, offset + 2), 16) * (1 - tintWeight),
  ).toString(16).padStart(2, '0')).join('')
}

function ensureWhiteContrast(color: string): string {
  let current = color
  for (let step = 0; step < 24; step += 1) {
    if (1.05 / (colorLuminance(current) + 0.05) >= 4.6) return current
    current = mixHex(current, '#000000', 0.1)
  }
  return '#000000'
}

function resolvePalette(definition: AppThemeDefinition) {
  const isDark = definition.scheme === 'dark'
  const background = definition.colors.background
  const foreground = definition.colors.foreground
  // Raised surfaces stay close to the page in dark themes: several dark
  // palettes already sit near the 4.5:1 boundary, so a large lift would make
  // every foreground pairing unreadable.
  const panel = definition.overrides?.panel ?? (isDark ? mixHex(background, foreground, 0.03) : mixHex(background, '#FFFFFF', 0.22))
  const sidebar = definition.overrides?.sidebar ?? (isDark ? mixHex(background, foreground, 0.045) : mixHex(background, foreground, 0.032))
  const raised = definition.overrides?.raised ?? (isDark ? mixHex(background, foreground, 0.055) : mixHex(background, '#FFFFFF', 0.34))
  // Secondary text appears on the page, sidebar, and cards; keep 4.5:1
  // against the least contrasty surface so every placement stays readable.
  const textSurface = isDark ? raised : sidebar
  const accent = readableAccent(definition.colors.accent, textSurface, foreground)
  // Filled controls use a deeper action tone so white labels stay legible even
  // when the accent itself must be light for text on a dark canvas.
  const action = ensureWhiteContrast(accent)

  const status = (color: string) => readableAccent(color, textSurface, foreground)

  return {
    border: `color-mix(in srgb, ${foreground} ${isDark ? 18 : 22}%, transparent)`,
    panel,
    sidebar,
    raised,
    hover: `color-mix(in srgb, ${foreground} ${isDark ? 9 : 10}%, transparent)`,
    accentHover: `color-mix(in srgb, ${accent} 82%, ${foreground})`,
    accentMuted: `color-mix(in srgb, ${accent} ${isDark ? 20 : 14}%, transparent)`,
    action,
    actionHover: mixHex(action, '#000000', 0.08),
    actionContrast: '#FFFFFF',
    ...definition.overrides,
    success: status(definition.overrides?.success ?? (isDark ? '#8FB996' : '#52745A')),
    warning: status(definition.overrides?.warning ?? (isDark ? '#D6A45E' : '#9A6A32')),
    danger: status(definition.overrides?.danger ?? (isDark ? '#D98782' : '#A14F4B')),
    secondary: definition.overrides?.secondary ? readableAccent(definition.overrides.secondary, textSurface, foreground) : mutedText(foreground, textSurface, 0.72),
    tertiary: definition.overrides?.tertiary ? readableAccent(definition.overrides.tertiary, textSurface, foreground) : mutedText(foreground, textSurface, 0.62),
    accent,
    accentContrast: getContrastColor(accent),
  }
}

// Bound the manuscript tint against the opposite extreme, including when the
// user pairs a light theme with a dark photograph (or the reverse).
function minimumPageTint({ scheme, colors }: AppThemeDefinition) {
  const ink = colorLuminance(colors.foreground) + 0.05
  const light = scheme === 'light'
  for (let tint = 0; tint < 100; tint++) {
    const surface = mixHex(light ? '#000000' : '#ffffff', colors.background, tint / 100)
    const paper = colorLuminance(surface) + 0.05
    if ((light ? paper / ink : ink / paper) >= 4.6) return tint
  }
  return 100
}

function resolveTheme(id: keyof typeof APP_THEMES, definition: AppThemeDefinition) {
  const { colors, name, scheme, style } = definition
  return { id, name, scheme, style, colors, palette: resolvePalette(definition), pageTint: minimumPageTint(definition) }
}

export const appThemes = Object.keys(APP_THEMES).filter(isAppThemeId).map(id => resolveTheme(id, APP_THEMES[id]))
const themesById = new Map(appThemes.map(theme => [theme.id, theme]))
const defaultTheme = themesById.get(DEFAULT_APP_THEME_ID)!

export function getAppTheme(id: string | undefined) {
  return isAppThemeId(id) ? themesById.get(id) ?? defaultTheme : defaultTheme
}

type AppTheme = ReturnType<typeof resolveTheme>

export function themeAttributes(theme: AppTheme) {
  return {
    'data-aw-theme-id': theme.id,
    'data-aw-theme': theme.scheme,
    'data-aw-theme-style': theme.style,
  }
}

export function themeVariables(theme: AppTheme) {
  const { colors, palette } = theme
  return {
    ...glassVariables(defaultBackground),
    '--aw-bg': colors.background,
    '--aw-min-page-tint': theme.pageTint + '%',
    '--aw-fg': colors.foreground,
    '--aw-line-number': palette.secondary,
    '--aw-document-selection': colors.selection,
    '--aw-document-inactive-selection': colors.inactiveSelection ?? `color-mix(in srgb, ${colors.selection} 50%, transparent)`,
    '--aw-border': palette.border,
    '--aw-panel-bg': palette.panel,
    '--aw-sidebar-bg': palette.sidebar,
    '--aw-raised-bg': palette.raised,
    '--aw-hover-bg': palette.hover,
    '--aw-active-bg': palette.accentMuted,
    '--aw-active-fg': palette.accent,
    '--aw-active-hover': palette.accentHover,
    '--aw-active-contrast': palette.accentContrast,
    '--aw-action-bg': palette.action,
    '--aw-action-hover': palette.actionHover,
    '--aw-action-contrast': palette.actionContrast,
    '--aw-secondary-fg': palette.secondary,
    '--aw-tertiary-fg': palette.tertiary,
    '--aw-success': palette.success,
    '--aw-warning': palette.warning,
    '--aw-danger': palette.danger,
  }
}

export const backgroundPresets = {
  专注: { bgOpacity: 0.55, glassTransparency: 40, glassBlur: 18 },
  均衡: { bgOpacity: 0.8, glassTransparency: 75, glassBlur: 9 },
  通透: { bgOpacity: 1, glassTransparency: 100, glassBlur: 3 },
}

export const centeredCrop = { bgZoom: 1, bgX: 50, bgY: 50 }
export const defaultBackground: BackgroundPreferences = {
  ...backgroundPresets.均衡, ...centeredCrop, bgMode: 'cover', followBackground: true,
}

export function glassVariables({ glassTransparency, glassBlur }: BackgroundPreferences) {
  return {
    '--aw-transparency': glassTransparency + '%',
    '--aw-blur': glassBlur + 'px',
  }
}

export function backgroundStyle(image: string, { bgMode, bgOpacity, bgZoom, bgX, bgY }: BackgroundPreferences) {
  const position = bgMode === 'cover' ? `${bgX}% ${bgY}%` : 'center'
  return {
    backgroundImage: 'url(' + image + ')',
    backgroundSize: bgMode === 'tile' ? 'auto' : bgMode,
    backgroundRepeat: bgMode === 'tile' ? 'repeat' : 'no-repeat',
    backgroundPosition: position,
    transformOrigin: position,
    transform: bgMode === 'cover' && bgZoom > 1 ? `scale(${bgZoom})` : undefined,
    opacity: bgOpacity,
  }
}

let themeSwitchFrame = 0

export function applyAppTheme(id: string) {
  const root = document.documentElement
  const theme = getAppTheme(id)
  if (root.dataset.awThemeId === theme.id) return

  root.toggleAttribute('data-aw-theme-switching', true)
  for (const [name, value] of Object.entries(themeAttributes(theme))) root.setAttribute(name, value)
  for (const [name, value] of Object.entries(themeVariables(theme))) root.style.setProperty(name, value)
  cancelAnimationFrame(themeSwitchFrame)
  // Let the new palette paint once before restoring interaction transitions.
  themeSwitchFrame = requestAnimationFrame(() => {
    themeSwitchFrame = requestAnimationFrame(() => root.removeAttribute('data-aw-theme-switching'))
  })
}
