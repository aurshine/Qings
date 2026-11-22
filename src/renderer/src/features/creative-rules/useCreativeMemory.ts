import { showError } from '../../utils/toastManager'
import { useEffect, useRef, useState } from 'react'
import { ProjectRequestGuard, type ProjectResourceSnapshot } from '../../../../shared/project-ref'
import type { CreativeMemoryDocument, MemorySummary } from '../../../../shared/app-contracts'
import { useRecoverableSave } from '../../hooks/useRecoverableSave'
import { settleEditorInputs } from '../../hooks/editor-input'

const noSelection: MemorySummary = { path: '', name: '' }

type MemoryDialog = { action: 'create' } | { action: 'rename' | 'delete'; target: MemorySummary }

export function useCreativeMemory(rootPath: string | null) {
  const [baseline, setBaseline] = useState<ProjectResourceSnapshot<CreativeMemoryDocument> | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [remote, setRemote] = useState<ProjectResourceSnapshot<CreativeMemoryDocument> | null>(null)
  const [items, setItems] = useState<MemorySummary[]>([])
  const [selected, setSelected] = useState<MemorySummary>(noSelection)
  const [dialog, setDialog] = useState<MemoryDialog | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const requests = useRef(new ProjectRequestGuard(rootPath))
  const projectRef = useRef(rootPath)
  projectRef.current = rootPath
  const initial = baseline?.projectRef === rootPath && baseline.path === selected.path ? baseline : null
  const document = useRecoverableSave(rootPath, selected.path, initial ? { value: initial.content, version: initial.digest } : null, async (value, version) => {
    const result = await window.electronAPI.saveCreativeMemory(value, version, rootPath!, selected.path)
    if (result.projectRef !== rootPath || result.path !== selected.path) throw new Error('记忆保存响应地址不匹配')
    return { value: result.content, version: result.digest }
  }, 500)
  const content = document?.value ?? initial?.content ?? ''
  const dirty = !!document?.dirty
  const saving = !!document?.saving
  const loading = !!selected.path && !document?.loaded && !loadError && !document?.error
  const error = Boolean(document?.error || document?.conflict || document?.recoveryError || loadError)
  const saveLatest = () => document?.flush().catch(() => {}) ?? Promise.resolve()

  useEffect(() => {
    setItems([]); setSelected(noSelection); setDialog(null)
  }, [rootPath])

  useEffect(() => {
    let cancelled = false
    requests.current.switchProject(rootPath)
    setBaseline(current => current?.projectRef === rootPath && current.path === selected.path ? current : null)
    setRemote(null); setLoadError(false)
    if (!rootPath) return
    const refresh = () => {
      const accepts = requests.current.begin()
      setLoadError(false)
      void window.electronAPI.listMemory(rootPath).then(async list => {
        if (cancelled || !accepts({ projectRef: rootPath })) return
        if (list.projectRef !== rootPath) throw new Error('记忆列表响应身份不匹配')
        setItems(list.items)
        if (!list.items.some(item => item.path === selected.path)) {
          const first = list.items[0] ?? noSelection
          if (first.path !== selected.path) setSelected(first)
          return
        }
        const result = await window.electronAPI.readCreativeMemory(rootPath, selected.path)
        if (cancelled || !accepts({ projectRef: rootPath })) return
        if (result.projectRef !== rootPath || result.path !== selected.path) throw new Error('记忆读取响应地址不匹配')
        setBaseline(result)
      }).catch(reason => { if (!cancelled && accepts({ projectRef: rootPath })) { setLoadError(true); showError('读取记忆失败', reason) } })
    }
    refresh()
    const dispose = window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef === rootPath && (event.path === '/memory' || event.path?.startsWith('/memory/') || event.resourceIds?.includes(selected.path))) refresh()
    })
    return () => { cancelled = true; dispose(); requests.current.switchProject(null) }
  }, [rootPath, selected.path, refreshKey])

  const inspectConflict = async () => {
    try { const accepts = requests.current.begin(); const result = await window.electronAPI.readCreativeMemory(rootPath!, selected.path); if (accepts(result) && result.path === selected.path) setRemote(result) }
    catch (reason) { showError('读取磁盘版本失败', reason) }
  }
  const editStructure = async (value?: string) => {
    if (!dialog) return
    const project = rootPath, action = dialog.action, target = dialog.action === 'create' ? null : dialog.target
    setDialog(null)
    try {
      if (!project) return
      if (document) await document.flush()
      const edits: Parameters<typeof window.electronAPI.editMemory>[1] = []
      const name = value?.trim()
      const parent = target ? target.path.slice(0, target.path.lastIndexOf('/')) : '/memory'
      if (name?.includes('/')) throw new Error('请输入资料名称')
      const destination = name === undefined ? undefined : parent + '/' + (name.endsWith('.md') ? name : name + '.md')
      if (action === 'create') edits.push({ path: destination!, digest: null, content: '' })
      else if (target) {
        const current = await window.electronAPI.readCreativeMemory(project, target.path)
        if (current.projectRef !== project || current.path !== target.path) throw new Error('资料地址不匹配，请刷新列表')
        edits.push({ path: target.path, digest: current.digest, content: action === 'delete' ? null : current.content, ...(action === 'rename' ? { destination } : {}) })
      }
      await window.electronAPI.editMemory(project, edits)
      if (project !== projectRef.current) return
      if (destination) {
        const list = await window.electronAPI.listMemory(project)
        if (project === projectRef.current) setSelected(list.items.find(item => item.path === destination) ?? noSelection)
      }
      setRefreshKey(key => key + 1)
    } catch (reason) { if (project === projectRef.current) showError('更新记忆资料失败', reason) }
  }

  const retryLoad = () => setRefreshKey(key => key + 1)
  const select = async (item: MemorySummary) => {
    try { await settleEditorInputs() } catch (reason) { showError('请先完成输入法候选，再切换记忆资料', reason); return }
    if (item.path === selected.path) {
      if (loadError) retryLoad()
      return
    }
    setBaseline(null)
    setSelected(item)
  }

  return { initial, document, content, dirty, saving, loading, error, loadError, remote, setRemote, items, selected, select, dialog, setDialog, saveLatest, retryLoad, inspectConflict, editStructure }
}

export type CreativeMemoryController = ReturnType<typeof useCreativeMemory>
