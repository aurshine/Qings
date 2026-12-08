import type { RequestUsage as Usage, UsageReport, StageUsage, DisplayTokenTotals } from './ai-contracts'

export function emptyUsage(): Usage {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
}
function addUsage(current: Usage | undefined, next: Usage): Usage {
  const value = current ?? emptyUsage()
  return { input: value.input + next.input, output: value.output + next.output,
    cacheRead: value.cacheRead + next.cacheRead, cacheWrite: value.cacheWrite + next.cacheWrite,
    totalTokens: value.totalTokens + next.totalTokens,
    ...(value.cacheWrite1h !== undefined || next.cacheWrite1h !== undefined ? { cacheWrite1h: (value.cacheWrite1h ?? 0) + (next.cacheWrite1h ?? 0) } : {}),
    ...(value.reasoning !== undefined || next.reasoning !== undefined ? { reasoning: (value.reasoning ?? 0) + (next.reasoning ?? 0) } : {}),
    cost: { input: value.cost.input + next.cost.input, output: value.cost.output + next.cost.output,
      cacheRead: value.cost.cacheRead + next.cost.cacheRead, cacheWrite: value.cost.cacheWrite + next.cost.cacheWrite, total: value.cost.total + next.cost.total } }
}
export function stageUsage(usage: Usage, stage: string): UsageReport {
  return { usage: structuredClone(usage), stages: [{ stage, usage: structuredClone(usage) }] }
}
export function addTokenUsage(current: UsageReport | undefined, next: UsageReport): UsageReport {
  const stages = new Map<string, Usage>()
  for (const item of [...current?.stages ?? [], ...next.stages]) stages.set(item.stage, addUsage(stages.get(item.stage), item.usage))
  return { usage: addUsage(current?.usage, next.usage), stages: [...stages].map(([stage, usage]): StageUsage => ({ stage, usage })) }
}
export function displayTokenTotals(usage: Usage): DisplayTokenTotals {
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite
  return { prompt_tokens: prompt, completion_tokens: usage.output, total_tokens: prompt + usage.output }
}

/** Average output rate across one completed model request, including time to first output. */
export function modelOutputTokensPerSecond({ stopReason, durationMs, usage }: {
  stopReason: string; durationMs?: number; usage: Pick<Usage, 'output'>
}): number | undefined {
  if (stopReason !== 'stop' && stopReason !== 'length' && stopReason !== 'toolUse') return undefined
  if (durationMs === undefined || durationMs <= 0 || !Number.isFinite(durationMs) || usage.output <= 0 || !Number.isFinite(usage.output)) return undefined
  return usage.output * 1000 / durationMs
}
