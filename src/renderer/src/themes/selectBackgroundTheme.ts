import { APP_THEMES, type AppThemeId } from '../../../shared/app-themes'

const LIGHT_SCHEME_THRESHOLD = 0.57
const HUE_BUCKET_COUNT = 24
const MIN_CHROMA = 0.024
const FULL_CHROMA_WEIGHT = 0.07
const MIN_HUE_SHARE = 0.10
const MAX_MATCH_CHROMA = 0.10
const LINEAR_SRGB = Array.from({ length: 256 }, (_, channel) => {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
})

// Oklab conversion from linear sRGB, as specified in CSS Color 4.
function toOklab(red: number, green: number, blue: number) {
  const r = LINEAR_SRGB[red]
  const g = LINEAR_SRGB[green]
  const b = LINEAR_SRGB[blue]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return {
    lightness: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  }
}

function themeColor(hex: string) {
  const rgb = Number.parseInt(hex.slice(1), 16)
  return toOklab(rgb >> 16, (rgb >> 8) & 255, rgb & 255)
}

const themeColors = (Object.keys(APP_THEMES) as AppThemeId[]).map(id => {
  const { scheme, colors } = APP_THEMES[id]
  const surface = themeColor(colors.background)
  const accent = themeColor(colors.accent)
  // The surface dominates the workspace. Include the accent to distinguish similar surfaces.
  return { id, scheme, a: 0.65 * surface.a + 0.35 * accent.a, b: 0.65 * surface.b + 0.35 * accent.b }
})

export function selectBackgroundTheme(pixels: Uint8ClampedArray): AppThemeId | null {
  const hues = Array.from({ length: HUE_BUCKET_COUNT }, () => ({ weight: 0, a: 0, b: 0 }))
  let weight = 0
  let lightness = 0
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3] / 255
    if (alpha === 0) continue
    const color = toOklab(pixels[index], pixels[index + 1], pixels[index + 2])
    weight += alpha
    lightness += color.lightness * alpha

    const chroma = Math.hypot(color.a, color.b)
    if (chroma < MIN_CHROMA) continue
    const position = Math.atan2(color.b, color.a) / (2 * Math.PI) * HUE_BUCKET_COUNT
    const hue = (Math.round(position) + HUE_BUCKET_COUNT) % HUE_BUCKET_COUNT
    // Capping the influence of chroma keeps small, saturated details from dominating.
    const hueWeight = alpha * Math.min(chroma / FULL_CHROMA_WEIGHT, 1)
    hues[hue].weight += hueWeight
    hues[hue].a += color.a * hueWeight
    hues[hue].b += color.b * hueWeight
  }
  if (weight === 0) return null

  const scheme = lightness / weight >= LIGHT_SCHEME_THRESHOLD ? 'light' : 'dark'
  let dominantHue = { weight: 0, a: 0, b: 0 }
  // Group neighboring hues so a gradient can contribute to a single peak.
  for (let hue = 0; hue < hues.length; hue += 1) {
    const previous = hues[(hue + hues.length - 1) % hues.length]
    const current = hues[hue]
    const next = hues[(hue + 1) % hues.length]
    const hueWeight = previous.weight + current.weight + next.weight
    if (hueWeight > dominantHue.weight) {
      dominantHue = { weight: hueWeight, a: previous.a + current.a + next.a, b: previous.b + current.b + next.b }
    }
  }
  if (dominantHue.weight < weight * MIN_HUE_SHARE) return scheme === 'light' ? 'porcelain-gray' : 'graphite-noir'

  const chroma = Math.hypot(dominantHue.a, dominantHue.b) / dominantHue.weight
  const scale = Math.min(1, MAX_MATCH_CHROMA / chroma) / dominantHue.weight
  const a = dominantHue.a * scale
  const b = dominantHue.b * scale
  let match: AppThemeId | null = null
  let bestDistance = Infinity
  for (const theme of themeColors) {
    if (theme.scheme !== scheme) continue
    const distance = (a - theme.a) ** 2 + (b - theme.b) ** 2
    if (distance < bestDistance) {
      match = theme.id
      bestDistance = distance
    }
  }
  return match
}
