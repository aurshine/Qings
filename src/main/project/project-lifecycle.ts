import { initializeProjectCommits, waitForProjectCommitQueue } from './project-commit'
import { drainProjectVfs, getProjectVfs, releaseProjectVfs } from './project-vfs'
import { releaseProjectSearch } from './search/project-search-service'
import { releaseTokenUsageCache } from './token-usage-store'
import { releaseWritingStatistics } from './vfs-statistics'

export async function mountProjectResources(root: string) {
  const startedAt = performance.now()
  await initializeProjectCommits(root)
  const recoveredAt = performance.now()
  await getProjectVfs(root)
  return {
    commitRecovery: Math.round(recoveredAt - startedAt),
    vfsMount: Math.round(performance.now() - recoveredAt),
  }
}

export async function releaseProjectResources(root: string, assertInactive: () => void): Promise<void> {
  await Promise.all([releaseProjectSearch(root), releaseWritingStatistics(root)])
  await waitForProjectCommitQueue(root)
  assertInactive()
  await releaseProjectVfs(root)
  releaseTokenUsageCache(root)
}

export function drainProjectResources(): Promise<void> {
  return drainProjectVfs()
}
