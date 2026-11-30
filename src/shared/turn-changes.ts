export type TurnChangeStatus = 'completed' | 'stopped' | 'failed'

export interface TurnFileChange {
  path: string
  before: string | null
  after: string | null
}

export interface TurnChangeSummary {
  id: string
  status: TurnChangeStatus
  files: Array<{ path: string; displayPath: string; kind: 'created' | 'modified' | 'deleted'; reverted?: true }>
}

export type TurnChangeRevertResult = { summary: TurnChangeSummary | null } | { error: string }
