import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { ProviderView } from '../../shared/model-catalog'
import { API_KEY_CHANGED_EVENT } from './constants'

interface ModelCatalog {
  providers: ProviderView[]
  loading: boolean
  error: string
}

const emptyCatalog: ModelCatalog = { providers: [], loading: false, error: '' }
const loadingCatalog: ModelCatalog = { ...emptyCatalog, loading: true }
const ModelCatalogContext = createContext<ModelCatalog | null>(null)

export function ModelCatalogProvider({ root, children }: { root: string | null; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<{ root: string | null; catalog: ModelCatalog }>({ root, catalog: root ? loadingCatalog : emptyCatalog })

  useEffect(() => {
    setSnapshot({ root, catalog: root ? loadingCatalog : emptyCatalog })
    if (!root) return

    let active = true
    let revision = 0
    const refresh = async () => {
      const current = ++revision
      const isCurrent = () => active && revision === current
      const publish = (providers: ProviderView[]) => {
        if (isCurrent()) setSnapshot({ root, catalog: { providers, loading: false, error: '' } })
      }
      const reportError = (cause: unknown) => {
        if (isCurrent()) setSnapshot(previous => ({
          root,
          catalog: { providers: previous.catalog.providers, loading: false, error: cause instanceof Error ? cause.message : '读取模型目录失败' },
        }))
      }

      setSnapshot(previous => ({ root, catalog: { ...previous.catalog, loading: true } }))
      try {
        publish(await window.electronAPI.getModelCatalog(root, 'local'))
      } catch (error) {
        reportError(error)
      }
      if (!isCurrent()) return
      try {
        publish(await window.electronAPI.getModelCatalog(root, 'refresh'))
      } catch (error) {
        reportError(error)
      }
    }

    void refresh()
    window.addEventListener(API_KEY_CHANGED_EVENT, refresh)
    window.addEventListener('qings:models-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener(API_KEY_CHANGED_EVENT, refresh)
      window.removeEventListener('qings:models-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [root])

  const catalog = snapshot.root === root ? snapshot.catalog : root ? loadingCatalog : emptyCatalog
  return <ModelCatalogContext.Provider value={catalog}>{children}</ModelCatalogContext.Provider>
}

export function useModelCatalog() {
  const catalog = useContext(ModelCatalogContext)
  if (!catalog) throw new Error('ModelCatalogProvider is required')
  return catalog
}
