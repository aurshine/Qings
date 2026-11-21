type ProjectCacheReleaser = (projectRef: string, stillInactive: () => boolean) => void | Promise<void>

const releasers = new Set<ProjectCacheReleaser>()

/** Feature caches register their own teardown without making the lifecycle coordinator import lazy UI modules. */
export function registerProjectCacheReleaser(releaser: ProjectCacheReleaser): () => void {
  releasers.add(releaser)
  return () => { releasers.delete(releaser) }
}

export async function releaseRegisteredProjectCaches(projectRef: string, stillInactive: () => boolean): Promise<void> {
  for (const release of releasers) {
    if (!stillInactive()) return
    await release(projectRef, stillInactive)
  }
}
