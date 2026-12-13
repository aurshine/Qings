export interface Comparison {
  path: string
  snapshotPath: string
  requestId: string
  turns: Array<{ id: string; label: string }>
}

export type OpenComparison = (comparison: Comparison) => Promise<boolean>
