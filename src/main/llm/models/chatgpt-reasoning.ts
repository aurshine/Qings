import type { ThinkingLevelMap } from '@earendil-works/pi-ai'

const DEFAULT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

export function readChatGPTReasoningEfforts(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((preset: unknown) => {
    if (preset && typeof preset === 'object' && 'effort' in preset && typeof preset.effort === 'string') {
      return [preset.effort]
    }
    return []
  })
}

export function chatGPTThinkingLevelMap(efforts = DEFAULT_LEVELS): ThinkingLevelMap {
  const supported = (effort: string) => efforts.includes(effort) ? effort : null
  return {
    off: supported('none'), minimal: supported('minimal'), low: supported('low'), medium: supported('medium'),
    high: supported('high'), xhigh: supported('xhigh'), max: supported('max'),
  }
}
