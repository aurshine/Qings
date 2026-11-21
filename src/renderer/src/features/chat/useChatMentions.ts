import { useEffect, useState } from 'react'
import type { ResourceDirectoryEntry } from '../../../../shared/app-contracts'

type DirectoryListing = {
  projectRef: string
  directory: string
  entries: ResourceDirectoryEntry[]
  failed: boolean
}

export function useChatMentions(projectRef: string | null, directory: string | null) {
  const [listing, setListing] = useState<DirectoryListing | null>(null)

  useEffect(() => {
    setListing(null)
    if (!projectRef || !directory) return
    let generation = 0
    const refresh = async () => {
      const request = ++generation
      try {
        const entries = await window.electronAPI.listResourceDirectory(directory, projectRef)
        if (request === generation) setListing({ projectRef, directory, entries, failed: false })
      } catch (error) {
        if (request !== generation) return
        console.warn('[ChatDialog] mention directory failed:', error)
        setListing({ projectRef, directory, entries: [], failed: true })
      }
    }
    void refresh()
    const unsubscribe = window.electronAPI.onAiResourceChanged(change => {
      if (change.projectRef === projectRef && (change.kind === 'structure' || change.kind === 'deleted')) void refresh()
    })
    return () => {
      generation++
      unsubscribe()
    }
  }, [projectRef, directory])

  return listing?.projectRef === projectRef && listing.directory === directory ? listing : null
}
