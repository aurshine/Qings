export const workspaceAreas = ['fiction', 'backstage', 'memory'] as const
export type WorkspaceArea = typeof workspaceAreas[number]
export const workspaceLabels: Record<WorkspaceArea, string> = { fiction: '正文', backstage: '幕后企划', memory: '记忆' }
