import type { UsageReport } from './ai-contracts'

export interface TokenUsageRecord {
  id: string
  occurredAt: number
  provider: string
  model: string
  source: 'chat' | 'title' | 'memory'
  usage: UsageReport
}
