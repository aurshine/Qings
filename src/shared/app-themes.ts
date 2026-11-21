export interface AppThemeDefinition {
  name: string
  scheme: 'light' | 'dark'
  style: 'crisp' | 'soft' | 'paper'
  colors: {
    background: string
    foreground: string
    accent: string
    selection: string
    inactiveSelection?: string
    currentLine: string
  }
  overrides?: Partial<{
    border: string
    panel: string
    sidebar: string
    raised: string
    hover: string
    accentHover: string
    accentMuted: string
    secondary: string
    tertiary: string
    success: string
    warning: string
    danger: string
  }>
}

export const APP_THEMES = {
  // ── 浅色主题 ────────────────────────────────────────────────────────────────
  'ia-light': {
    name: '森语苔光',
    scheme: 'light',
    style: 'soft',
    colors: {
      background: '#E7EAE0',
      foreground: '#2F3A31',
      accent: '#436A4F',
      selection: '#C4D6BF',
      inactiveSelection: '#D5E0D2',
      currentLine: '#DFE4D7',
    },
    overrides: {
      border: '#BAC4B6',
      hover: 'rgba(67, 106, 79, 0.10)',
      accentHover: '#355740',
      accentMuted: 'rgba(67, 106, 79, 0.16)',
      success: '#4B7456',
      warning: '#9A6B2F',
      danger: '#9E4F4B',
    },
  },
  'warm-parchment': {
    name: '麦穗暖纸',
    scheme: 'light',
    style: 'paper',
    colors: {
      background: '#F7F0DE',
      foreground: '#3B3126',
      accent: '#A64924',
      selection: '#E8D7B8',
      inactiveSelection: '#EFE3CA',
      currentLine: '#EFE6CE',
    },
    overrides: {
      border: '#D5C7AC',
      hover: 'rgba(166, 73, 36, 0.09)',
      accentHover: '#8A3B1B',
      accentMuted: 'rgba(166, 73, 36, 0.14)',
      success: '#557347',
      warning: '#9C621B',
      danger: '#A63E38',
    },
  },
  'oatmeal-linen': {
    name: '燕麦亚麻',
    scheme: 'light',
    style: 'soft',
    colors: {
      background: '#ECE9E2',
      foreground: '#343330',
      accent: '#435E82',
      selection: '#D3DBE4',
      inactiveSelection: '#E0E4E8',
      currentLine: '#E3DFD6',
    },
    overrides: {
      border: '#C8C3B8',
      hover: 'rgba(67, 94, 130, 0.10)',
      accentHover: '#354C6B',
      accentMuted: 'rgba(67, 94, 130, 0.15)',
      success: '#4B6F5B',
      warning: '#95662B',
      danger: '#9C4D4B',
    },
  },
  'celadon-porcelain': {
    name: '青瓷天青',
    scheme: 'light',
    style: 'paper',
    colors: {
      background: '#DFECE9',
      foreground: '#25373A',
      accent: '#286F74',
      selection: '#BBD6D4',
      inactiveSelection: '#CEE1DF',
      currentLine: '#D5E5E1',
    },
    overrides: {
      border: '#B4C9C5',
      hover: 'rgba(40, 111, 116, 0.10)',
      accentHover: '#1F5A5E',
      accentMuted: 'rgba(40, 111, 116, 0.15)',
      success: '#36745D',
      warning: '#93652C',
      danger: '#9C4D52',
    },
  },
  'glacier-mist': {
    name: '冰川晨雾',
    scheme: 'light',
    style: 'crisp',
    colors: {
      background: '#E4ECF4',
      foreground: '#27313E',
      accent: '#396494',
      selection: '#C4D5E7',
      inactiveSelection: '#D5E0EC',
      currentLine: '#DAE4EE',
    },
    overrides: {
      border: '#BBC8D6',
      hover: 'rgba(57, 100, 148, 0.10)',
      accentHover: '#2D527A',
      accentMuted: 'rgba(57, 100, 148, 0.15)',
      success: '#3B7364',
      warning: '#92662E',
      danger: '#A04A55',
    },
  },
  'apricot-silk': {
    name: '杏花微雨',
    scheme: 'light',
    style: 'soft',
    colors: {
      background: '#F4E8E3',
      foreground: '#3E2E2C',
      accent: '#9C4850',
      selection: '#E7CBC7',
      inactiveSelection: '#EEDAD6',
      currentLine: '#ECE0DA',
    },
    overrides: {
      border: '#D5C0BA',
      hover: 'rgba(156, 72, 80, 0.10)',
      accentHover: '#803940',
      accentMuted: 'rgba(156, 72, 80, 0.14)',
      success: '#4F7356',
      warning: '#9B6529',
      danger: '#A43E44',
    },
  },
  'wisteria-cloud': {
    name: '紫藤烟岚',
    scheme: 'light',
    style: 'soft',
    colors: {
      background: '#ECE7F2',
      foreground: '#332E3D',
      accent: '#69528C',
      selection: '#D7CCE6',
      inactiveSelection: '#E2DAEC',
      currentLine: '#E3DDEA',
    },
    overrides: {
      border: '#C7BFD4',
      hover: 'rgba(105, 82, 140, 0.10)',
      accentHover: '#544073',
      accentMuted: 'rgba(105, 82, 140, 0.15)',
      success: '#4B7261',
      warning: '#936431',
      danger: '#9D4A5B',
    },
  },
  'tea-scroll': {
    name: '浅焙乌龙',
    scheme: 'light',
    style: 'paper',
    colors: {
      background: '#E2DAC7',
      foreground: '#31291F',
      accent: '#715328',
      selection: '#CEC0A2',
      inactiveSelection: '#D9CEB6',
      currentLine: '#D9D0BA',
    },
    overrides: {
      border: '#BFB49D',
      hover: 'rgba(113, 83, 40, 0.10)',
      accentHover: '#59401D',
      accentMuted: 'rgba(113, 83, 40, 0.16)',
      success: '#4D6D47',
      warning: '#8E5B1E',
      danger: '#97473E',
    },
  },
  'silver-birch': {
    name: '银桦素笺',
    scheme: 'light',
    style: 'crisp',
    colors: {
      background: '#F3F4F0',
      foreground: '#2D3234',
      accent: '#2C6E5E',
      selection: '#CFE0DA',
      inactiveSelection: '#DFEAE6',
      currentLine: '#EAECE7',
    },
    overrides: {
      border: '#C9CEC9',
      hover: 'rgba(44, 110, 94, 0.09)',
      accentHover: '#22584B',
      accentMuted: 'rgba(44, 110, 94, 0.14)',
      success: '#2E7255',
      warning: '#946526',
      danger: '#A34848',
    },
  },
  'autumn-ginkgo': {
    name: '银杏秋笺',
    scheme: 'light',
    style: 'paper',
    colors: {
      background: '#EFE6C8',
      foreground: '#35311E',
      accent: '#7A5A13',
      selection: '#DDD09E',
      inactiveSelection: '#E6DCB6',
      currentLine: '#E7DCBA',
    },
    overrides: {
      border: '#CBBF96',
      hover: 'rgba(122, 90, 19, 0.10)',
      accentHover: '#61460D',
      accentMuted: 'rgba(122, 90, 19, 0.16)',
      success: '#4F7043',
      warning: '#8F5B16',
      danger: '#9B483B',
    },
  },

  'porcelain-gray': {
    name: '云灰白瓷',
    scheme: 'light',
    style: 'crisp',
    colors: {
      background: '#EEEFF0',
      foreground: '#292C30',
      accent: '#53565A',
      selection: '#D2D5D8',
      inactiveSelection: '#DFE1E3',
      currentLine: '#E6E8EA',
    },
  },
  'terracotta-dawn': {
    name: '赤陶晨光',
    scheme: 'light',
    style: 'paper',
    colors: {
      background: '#F3DDD0',
      foreground: '#3A2822',
      accent: '#9B482F',
      selection: '#E7BDAB',
      inactiveSelection: '#EDD0C0',
      currentLine: '#EED4C4',
    },
  },
  'olive-leaf': {
    name: '橄榄晴野',
    scheme: 'light',
    style: 'soft',
    colors: {
      background: '#E5E8CB',
      foreground: '#303522',
      accent: '#58682D',
      selection: '#CDD6A7',
      inactiveSelection: '#D9DFBA',
      currentLine: '#DDE2BD',
    },
  },

  // ── 深色主题 ────────────────────────────────────────────────────────────────
  'ia-dark': {
    name: '静夜墨影',
    scheme: 'dark',
    style: 'crisp',
    colors: {
      background: '#1B1C1E',
      foreground: '#D0D2D4',
      accent: '#76A8CC',
      selection: '#303740',
      inactiveSelection: '#262A30',
      currentLine: '#222427',
    },
    overrides: {
      accentHover: '#92BCE0',
      secondary: '#A5ADB5',
      tertiary: '#808890',
      success: '#88B894',
      warning: '#D4A562',
      danger: '#D88884',
    },
  },
  'nord-night': {
    name: '极地长夜',
    scheme: 'dark',
    style: 'crisp',
    colors: {
      background: '#262D3A',
      foreground: '#D5DCE6',
      accent: '#82B8C9',
      selection: '#3B4659',
      inactiveSelection: '#313A4A',
      currentLine: '#2E3645',
    },
    overrides: {
      accentHover: '#9CCADC',
      success: '#8EBC97',
      warning: '#D7AE6E',
      danger: '#D6898E',
    },
  },
  'everforest-dark': {
    name: '雨林苔影',
    scheme: 'dark',
    style: 'soft',
    colors: {
      background: '#232B26',
      foreground: '#D3CAB2',
      accent: '#98B879',
      selection: '#38473C',
      inactiveSelection: '#2E3931',
      currentLine: '#2B342E',
    },
    overrides: {
      accentHover: '#AFCB93',
      success: '#96BC84',
      warning: '#D6AC68',
      danger: '#DA8B82',
    },
  },
  'hearth-umber': {
    name: '炉火深棕',
    scheme: 'dark',
    style: 'paper',
    colors: {
      background: '#27201B',
      foreground: '#DFD0B7',
      accent: '#DE8A4C',
      selection: '#473A30',
      inactiveSelection: '#372D25',
      currentLine: '#302822',
    },
    overrides: {
      accentHover: '#EAA26B',
      success: '#9DB87C',
      warning: '#DFA95B',
      danger: '#DE877B',
    },
  },
  'deep-sea-slate': {
    name: '深海青墨',
    scheme: 'dark',
    style: 'paper',
    colors: {
      background: '#132930',
      foreground: '#C7D8D8',
      accent: '#5AB3AF',
      selection: '#23454E',
      inactiveSelection: '#1B373F',
      currentLine: '#1A343C',
    },
    overrides: {
      accentHover: '#7BC6C2',
      success: '#7EB99B',
      warning: '#D1A666',
      danger: '#D58788',
    },
  },
  'velvet-plum': {
    name: '暮紫绒幕',
    scheme: 'dark',
    style: 'soft',
    colors: {
      background: '#261E2E',
      foreground: '#DAD2E0',
      accent: '#B994D6',
      selection: '#3F324D',
      inactiveSelection: '#32283D',
      currentLine: '#2E2538',
    },
    overrides: {
      accentHover: '#CBAEE3',
      success: '#8DBA9E',
      warning: '#D8AD6E',
      danger: '#DE8B96',
    },
  },
  'sumi-indigo': {
    name: '浮世靛夜',
    scheme: 'dark',
    style: 'paper',
    colors: {
      background: '#1C1F2C',
      foreground: '#D8D3C0',
      accent: '#89A2D4',
      selection: '#30364D',
      inactiveSelection: '#262B3D',
      currentLine: '#232737',
    },
    overrides: {
      accentHover: '#A3B8E2',
      success: '#8FB997',
      warning: '#D7AD68',
      danger: '#DB8A88',
    },
  },
  'espresso-mocha': {
    name: '醇香摩卡',
    scheme: 'dark',
    style: 'soft',
    colors: {
      background: '#2A2225',
      foreground: '#DDD1CF',
      accent: '#D68C8E',
      selection: '#45363B',
      inactiveSelection: '#372B2F',
      currentLine: '#332A2D',
    },
    overrides: {
      accentHover: '#E3A4A6',
      success: '#94BA99',
      warning: '#DAAC6B',
      danger: '#E08C8C',
    },
  },
  'obsidian-gold': {
    name: '玄石松烟',
    scheme: 'dark',
    style: 'paper',
    colors: {
      background: '#191916',
      foreground: '#D5CFC0',
      accent: '#C8A866',
      selection: '#343229',
      inactiveSelection: '#27261F',
      currentLine: '#22211D',
    },
    overrides: {
      accentHover: '#D8BC81',
      success: '#8FB78D',
      warning: '#D8AC62',
      danger: '#D78880',
    },
  },
  'midnight-cypress': {
    name: '松夜幽蓝',
    scheme: 'dark',
    style: 'crisp',
    colors: {
      background: '#152221',
      foreground: '#CEE0DC',
      accent: '#64B899',
      selection: '#273C3A',
      inactiveSelection: '#1E2F2E',
      currentLine: '#1C2C2B',
    },
    overrides: {
      accentHover: '#82CAB0',
      success: '#7EBD99',
      warning: '#D2A866',
      danger: '#D68887',
    },
  },
  'graphite-noir': {
    name: '石墨暗房',
    scheme: 'dark',
    style: 'crisp',
    colors: {
      background: '#222223',
      foreground: '#E0E0E0',
      accent: '#B8B8BA',
      selection: '#414143',
      inactiveSelection: '#333334',
      currentLine: '#2D2D2E',
    },
  },
  'mulberry-ember': {
    name: '桑果余烬',
    scheme: 'dark',
    style: 'soft',
    colors: {
      background: '#321B25',
      foreground: '#EBD8DC',
      accent: '#E799AE',
      selection: '#593344',
      inactiveSelection: '#462734',
      currentLine: '#3C222D',
    },
  },
  'cobalt-hour': {
    name: '钴蓝夜航',
    scheme: 'dark',
    style: 'crisp',
    colors: {
      background: '#172749',
      foreground: '#DCE5F7',
      accent: '#94B8FF',
      selection: '#324B7A',
      inactiveSelection: '#263D64',
      currentLine: '#203459',
    },
  },
} satisfies Record<string, AppThemeDefinition>

export type AppThemeId = keyof typeof APP_THEMES
export const DEFAULT_APP_THEME_ID = 'ia-light' satisfies AppThemeId

export function isAppThemeId(value: unknown): value is AppThemeId {
  return typeof value === 'string' && Object.hasOwn(APP_THEMES, value)
}
