import { showError } from './utils/toastManager'
import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import type { ProjectModelRef, ProviderView, ReasoningEffort } from '../../shared/model-catalog'
import { API_KEY_CHANGED_EVENT } from './constants'

export interface ProjectModelOption extends ProjectModelRef {
  label: string
  providerName: string
  contextWindow: number
  thinkingLevels: ReasoningEffort[]
}

export function modelSelectionKey({ provider, model }: ProjectModelRef): string {
  return `${provider}::${model}`
}

export function getSelectableProjectModels(providers: ProviderView[], selectedModels?: Record<string, string[]>): ProjectModelOption[] {
  return providers.flatMap(provider => {
    if (!provider.configured) return []
    const selected = selectedModels?.[provider.id] ?? []
    return provider.models.filter(model => selected.includes(model.id)).map(model => ({
      provider: provider.id, model: model.id, label: model.name, providerName: provider.name,
      contextWindow: model.contextWindow, thinkingLevels: model.thinkingLevels,
    }))
  })
}

interface ModelCatalog {
  providers: ProviderView[]
  loading: boolean
  error: string
}

const emptyCatalog: ModelCatalog = { providers: [], loading: false, error: '' }
const loadingCatalog: ModelCatalog = { ...emptyCatalog, loading: true }
const ModelCatalogContext = createContext<ModelCatalog | null>(null)

export function ModelCatalogProvider({ root, children, onRefresh }: { root: string | null; children: ReactNode; onRefresh?: () => void }) {
  const refreshSelection = useEffectEvent(() => onRefresh?.())
  const [snapshot, setSnapshot] = useState<{ root: string | null; catalog: ModelCatalog }>({ root, catalog: root ? loadingCatalog : emptyCatalog })

  useEffect(() => {
    setSnapshot({ root, catalog: root ? loadingCatalog : emptyCatalog })
    if (!root) return

    let active = true
    let revision = 0
    let refreshing = false
    let authorizationNotice = ''
    const refresh = async (event?: Event) => {
      if (event) refreshSelection()
      if (event?.type === 'focus' && refreshing) return
      const manual = event?.type === 'qings:refresh-models'
      refreshing = true
      const current = ++revision
      const isCurrent = () => active && revision === current
      const publish = (providers: ProviderView[], currentMode: 'local' | 'refresh') => {
        if (!isCurrent()) return
        setSnapshot({ root, catalog: { providers, loading: false, error: '' } })
        if (currentMode === 'refresh') {
          const failures = providers.filter(provider => provider.error)
          const authorization = failures.find(provider => provider.authorizationRequired)?.error ?? ''
          if (manual && failures.length) {
            showError('部分模型列表刷新失败', failures.map(provider => `${provider.name}：${provider.error}`).join('\n'))
          } else if (authorization && authorization !== authorizationNotice) {
            showError('ChatGPT 套餐需要重新授权', authorization)
          }
          authorizationNotice = authorization
        }
      }
      const reportError = (cause: unknown) => {
        if (!isCurrent()) return
        showError('读取模型目录失败', cause)
        setSnapshot(previous => ({
          root,
          catalog: { providers: previous.catalog.providers, loading: false, error: '读取模型目录失败' },
        }))
      }

      setSnapshot(previous => ({ root, catalog: { ...previous.catalog, loading: true } }))
      try {
        publish(await window.electronAPI.getModelCatalog(root, 'local'), 'local')
      } catch (error) {
        reportError(error)
      }
      if (!isCurrent()) return
      try {
        publish(await window.electronAPI.getModelCatalog(root, manual ? 'refresh' : 'automatic'), 'refresh')
      } catch (error) {
        if (manual) reportError(error)
        else if (isCurrent()) {
          void window.electronAPI.reportError('models.catalog', '后台刷新模型目录失败').catch(() => {})
        }
      } finally {
        if (isCurrent()) refreshing = false
      }
    }

    void refresh()
    window.addEventListener(API_KEY_CHANGED_EVENT, refresh)
    window.addEventListener('qings:models-changed', refresh)
    window.addEventListener('qings:refresh-models', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener(API_KEY_CHANGED_EVENT, refresh)
      window.removeEventListener('qings:models-changed', refresh)
      window.removeEventListener('qings:refresh-models', refresh)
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
