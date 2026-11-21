/** Shared catalogue for the picker, document layout and persisted font validation. */
export const WRITING_FONTS = [
  { id: 'serif', label: '宋体 · 衬线', family: '"Source Han Serif SC", "Noto Serif SC", SimSun, serif', description: '使用本机宋体，适合偏爱传统书页风格的写作与阅读。' },
  { id: 'sans', label: '黑体 · 无衬线', family: 'system-ui, sans-serif', description: '使用系统黑体，适合简洁清晰的日常写作。' },
  { id: 'source-han-serif', label: '思源宋体', family: '"Qings Source Han Serif", "Source Han Serif SC", "Noto Serif SC", SimSun, serif', description: '内置 · 宋体风格，适合小说、散文与长篇阅读。' },
  { id: 'source-han-sans', label: '思源黑体', family: '"Qings Source Han Sans", system-ui, sans-serif', description: '内置 · 黑体风格，适合屏幕写作与反复校对。' },
  { id: 'lxgw-wenkai-screen', label: '霞鹜文楷 · 屏幕版', family: '"Qings LXGW WenKai Screen", KaiTi, serif', description: '内置 · 楷书风格，字重针对屏幕阅读调整。' },
] as const

export type WritingFont = typeof WRITING_FONTS[number]['id']

export function isWritingFont(value: unknown): value is WritingFont {
  return WRITING_FONTS.some(font => font.id === value)
}

export function writingFont(value: WritingFont) {
  return WRITING_FONTS.find(font => font.id === value) ?? WRITING_FONTS[0]
}
