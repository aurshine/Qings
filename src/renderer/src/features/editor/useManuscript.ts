import type { WorkspaceArea } from '../../../../shared/workspace-area'
import { loadProjectUIState, queueProjectUIState } from '../../hooks/project-ui-state'
import { useEffect, useRef, useState } from 'react'
import { showError, showToast } from '../../utils/toastManager'
import type { ManuscriptDraft, ManuscriptSnapshot } from '../../../../shared/manuscript'
import { MAX_MANUSCRIPT_BYTES } from '../../../../shared/manuscript'
import { acquireDocumentSession, observeDocument, flushEditorSaves, discardEditorSave, editorDiscardPending, registerEditorSave } from '../../hooks/useRecoverableSave'
import { DocumentSession, DocumentConflict, type SavedValue } from '../../hooks/document-session'
import { settleEditorInputs } from '../../hooks/editor-input'

const api = () => window.electronAPI
const normalize = (path: string) => path.toLowerCase()
interface ActiveDocument {
  session: DocumentSession<string>
  path: string
  observedDisk?: { baseline: SavedValue<string>; digest: string }
}

export function useManuscript(rootPath: string | null, setRoot: (path: string) => void, area: WorkspaceArea = 'fiction') {
  const safeRelative = (value: unknown): value is string => typeof value === 'string' && value.startsWith('/' + area + '/')
  const lastKey = area === 'fiction' ? 'lastActiveFile' : area === 'memory' ? 'lastMemoryFile' : 'lastBackstageFile'
  const [document, setDocument] = useState<ActiveDocument | null>(null)
  const current = useRef<ActiveDocument | null>(null)
  const [, redraw] = useState(0)
  const activeProjectRoot = useRef(rootPath)
  const refreshing = useRef<object | null>(null)
  const ready = useRef(false)
  const [startupReady, setStartupReady] = useState(false)
  const busy = useRef(true)
  const [isBusy, setIsBusy] = useState(true)
  const generation = useRef(0)
  const detach = useRef<(() => void) | null>(null)
  const lock = (value: boolean) => { busy.current = value; setIsBusy(value) }
  const isTransitionBlocked = () => busy.current || !ready.current
  const remember = (path: string | null) => {
    const root = activeProjectRoot.current
    if (!root) return
    const relative = path ?? ''
    queueProjectUIState(root, { [lastKey]: relative })
  }
  const makeSession = (root: string, path: string, disk: ManuscriptSnapshot) => {
    let baselineRef: string | undefined
    let baselineVersion: string | undefined
    const writer = async (value: string, version: string) => {
      try {
        const result = await api().saveManuscript(path, value, version, root)
        if (result.projectRef !== root || result.resourceId !== path) throw new DocumentConflict('文稿保存响应地址不匹配')
        return { value: result.content, version: result.digest }
      } catch (error) {
        try {
          const incoming = await api().readManuscript(path, root, version)
          if (incoming.projectRef !== root || incoming.resourceId !== path || incoming.status !== 'unchanged') throw new DocumentConflict('原文稿已更改，请处理冲突或另存为。')
        } catch (readError) {
          if (readError instanceof DocumentConflict) throw readError
          throw new DocumentConflict('原文稿无法读取，请另存保留当前输入。')
        }
        throw error
      }
    }
    const session = acquireDocumentSession(root, path, () => new DocumentSession(root, path, { value: disk.content, version: disk.digest }, writer, value => typeof value === 'string', {
      read: async () => {
        const draft = await api().readManuscriptDraft(path, root)
        baselineRef = draft?.baselineRef; baselineVersion = draft?.digest
        return draft ? JSON.stringify(draft) : null
      },
      decode: raw => {
        const draft = JSON.parse(raw) as ManuscriptDraft
        return { value: draft.content, baseline: { value: draft.baseline!, version: draft.digest }, editRevision: draft.editRevision }
      },
      encode: (value, baseline, editRevision) => JSON.stringify({ content: value, digest: baseline.version, ...(baselineRef && baselineVersion === baseline.version ? { baselineRef } : { baseline: baseline.value }), editRevision }),
      write: async raw => {
        const draft = raw ? JSON.parse(raw) as ManuscriptDraft : null
        const ref = await api().saveManuscriptDraft(path, draft, root)
        baselineRef = ref ?? undefined; baselineVersion = draft?.digest
      },
    }, 800))
    return { session }
  }
  const bind = async (next: ActiveDocument) => {
    await next.session.whenReady()
    if (next.session.root !== activeProjectRoot.current) return
    detach.current?.()
    current.current = next
    setDocument(next)
    const unregister = registerEditorSave(next.session)
    const unsubscribe = observeDocument(next.session, () => redraw(value => value + 1))
    detach.current = () => { unsubscribe(); unregister() }
  }
  const clearDocument = () => {
    detach.current?.()
    detach.current = null
    current.current = null
    setDocument(null)
  }
  const handleMissingDocument = (active: ActiveDocument, removedByProject = false): boolean => {
    if (current.current !== active) return false
    const { session } = active
    if (session.dirty && !removedByProject) {
      session.markConflict('文稿已移出项目，请另存保留当前输入。')
      return false
    }
    clearDocument()
    discardEditorSave(session)
    remember(null)
    return true
  }
  const load = async (path: string) => {
    const root = activeProjectRoot.current!
    await editorDiscardPending(root, path)
    let disk: ManuscriptSnapshot = { content: '', digest: '' }
    let missing = false
    try {
      const result = await api().readManuscript(path, root)
      if (result.projectRef !== root || result.resourceId !== path) throw new Error('文稿读取响应地址不匹配')
      disk = result
    } catch { missing = true }
    const { session } = makeSession(root, path, disk)
    await session.whenReady()
    if (!missing) session.reconcile({ value: disk.content, version: disk.digest })
    if (missing) {
      if (!session.dirty) throw new Error('文稿无法读取，且没有恢复稿')
      session.markConflict('已恢复草稿，但原文稿无法读取。请另存为。')
    }
    const observedDisk = missing ? undefined : { baseline: session.baseline, digest: disk.digest }
    await bind({ session, path, observedDisk }); if (root === activeProjectRoot.current) remember(path)
  }
  useEffect(() => {
    if (area === 'fiction') return
    let active = true
    clearDocument()
    activeProjectRoot.current = rootPath
    ready.current = Boolean(rootPath)
    lock(true)
    if (rootPath) void loadProjectUIState(rootPath).then(async state => {
      if (!active) return
      const path = state[lastKey]
      if (safeRelative(path)) await load(path)
    }).catch(error => { if (active) showError('恢复文档失败', error) }).finally(() => { if (active) lock(false) })
    return () => { active = false; activeProjectRoot.current = null; detach.current?.() }
  }, [rootPath, area])
  const change = (value: string) => {
    if (busy.current || !ready.current) return
    if (value.length > MAX_MANUSCRIPT_BYTES / 3 && new TextEncoder().encode(value).byteLength > MAX_MANUSCRIPT_BYTES) {
      showToast('error', '文稿不能超过 32 MiB')
      current.current?.session.rejectEdit()
      return
    }
    current.current?.session.change(value)
  }
  const flush = async (): Promise<boolean> => {
    const active = current.current
    if (!active) return true
    try { await active.session.flush(); return true }
    catch (error) {
      if (current.current !== active) return true
      const disk = await api().readManuscript(active.path, active.session.root, active.session.baseline.version).catch(() => undefined)
      if (disk?.projectRef === active.session.root && disk.resourceId === active.path
        && disk.status === 'missing' && handleMissingDocument(active)) return true
      if (current.current !== active) return true
      try { await active.session.persist() } catch { /* The session exposes recovery failure. */ }
      if (current.current !== active) return true
      if (!active.session.error && !active.session.conflict && !active.session.recoveryError) showError('保存当前文稿失败', error)
      return false
    }
  }
  const settleBeforeMutation = async () => {
    try { await settleEditorInputs(); return !busy.current && ready.current }
    catch (error) { showError('请先完成输入法候选，再切换文稿', error); return false }
  }
  const open = async (path: string): Promise<boolean> => {
    if (path === current.current?.path) return true
    if (busy.current || !ready.current) return false
    if (!await settleBeforeMutation()) return false
    lock(true); generation.current++
    const oldRoot = activeProjectRoot.current
    try {
      if (!await flush() || activeProjectRoot.current !== oldRoot) return false
      if (!oldRoot || !safeRelative(path)) throw new Error('文档必须属于当前分区')
      await load(path)
      return activeProjectRoot.current === oldRoot
    } catch (error) {
      showError('打开文稿失败', error); return false
    } finally { if (oldRoot === activeProjectRoot.current) lock(false) }
  }
  const changeProject = async (path: string): Promise<boolean> => {
    if (busy.current || !ready.current) return false
    if (!await settleBeforeMutation()) return false
    lock(true); generation.current++
    const oldRoot = activeProjectRoot.current
    try {
      if (!await flush()) return false
      if (oldRoot) await flushEditorSaves()
      path = (await api().setCurrentProjectPath(path))!
      activeProjectRoot.current = path
      const state = await loadProjectUIState(path)
      if (safeRelative(state.lastActiveFile)) {
        try { await load(state.lastActiveFile) }
        catch { clearDocument() }
      } else clearDocument()
      setRoot(path); return true
    } catch (error) {
      await api().setCurrentProjectPath(oldRoot ?? '').catch(() => {})
      activeProjectRoot.current = oldRoot
      showError('切换项目失败', error); return false
    } finally { lock(false) }
  }
  const saveAs = async (path = current.current?.path) => {
    const root = activeProjectRoot.current
    if (busy.current || !root || !path || !await settleBeforeMutation()) return
    lock(true)
    try {
      const source = current.current
      let content: string
      if (source?.path === path) {
        if (source.session.saving) await source.session.flush().catch(() => {})
        content = source.session.value
      } else {
        const disk = await api().readManuscript(path, root)
        if (disk.projectRef !== root || disk.resourceId !== path) throw new Error('文稿读取响应地址不匹配')
        content = disk.content
      }
      await api().saveMarkdownAs(content, root, path)
    } catch (error) { showError('另存文稿失败', error) }
    finally { lock(false) }
  }
  const refresh = async (structureChanged = false) => {
    const active = current.current
    if (!ready.current || busy.current || !active?.path) return
    if (!structureChanged && (refreshing.current || active.session.saving)) return
    const request = {}
    refreshing.current = request
    const documentGeneration = generation.current
    const isCurrent = () => refreshing.current === request && documentGeneration === generation.current && active === current.current
    const { session } = active
    const baseline = session.baseline
    const knownDigest = active.observedDisk?.baseline === baseline ? active.observedDisk.digest : baseline.version
    try {
      const disk = await api().readManuscript(active.path, session.root, knownDigest)
      if (!isCurrent()) return
      if (disk.projectRef !== session.root || disk.resourceId !== session.key) {
        if (!session.saving) session.markConflict('原文稿已删除或被替换，可另存保留。')
        return
      }
      if (disk.status === 'missing') {
        if (structureChanged || !session.saving) handleMissingDocument(active, structureChanged)
      } else if (disk.status === 'updated' && !session.saving && session.baseline === baseline) {
        session.reconcile({ value: disk.content, version: disk.digest })
        active.observedDisk = { baseline: session.baseline, digest: disk.digest }
      }
    } catch { if (isCurrent() && !session.saving) session.markConflict('文稿无法读取，可另存保留。') }
    finally { if (refreshing.current === request) refreshing.current = null }
  }
  const resolveConflict = async (useDisk: boolean) => {
    const active = current.current
    if (!active?.path || busy.current) return
    if (!await settleBeforeMutation()) return
    lock(true); generation.current++
    try {
      const disk = await api().readManuscript(active.path, active.session.root)
      if (disk.resourceId !== active.session.key || disk.projectRef !== active.session.root) throw new Error('文稿身份已改变，请另存保留当前输入')
      active.session.rebase({ value: disk.content, version: disk.digest }, useDisk)
      if (useDisk) await active.session.persist()
      else await active.session.flush()
    } catch (error) { showError('处理文稿冲突失败', error) }
    finally { lock(false) }
  }
  const relocate = (oldPath: string, newPath?: string) => {
    const active = current.current
    if (!active?.path || !(normalize(active.path) === normalize(oldPath) || normalize(active.path).startsWith(normalize(oldPath) + '/'))) return
    if (!newPath) { handleMissingDocument(active, true); return }
    generation.current++
    lock(true)
    const path = newPath + active.path.slice(oldPath.length)
    void load(path).catch(error => showError('打开文稿失败', error)).finally(() => lock(false))
  }
  useEffect(() => {
    if (area !== 'fiction') return
    let mounted = true
    void (async () => {
      try {
        const lastProject = await api().getLastProjectPath()
        if (!mounted) return
        if (lastProject) { ready.current = true; lock(false); if (!await changeProject(lastProject)) clearDocument() }
        else { await api().setCurrentProjectPath(''); clearDocument() }
      } catch (error) { showError('文稿无法恢复', error) }
      finally { if (mounted) { ready.current = true; lock(false); setStartupReady(true) } }
    })()
    return () => { mounted = false; detach.current?.() }
  }, [])
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 2500)
    const focus = () => void refresh()
    const dispose = api().onAiResourceChanged(event => {
      const active = current.current
      if (!active || event.projectRef !== active.session.root || event.scope !== 'workspace') return
      const structural = event.kind === 'structure' || event.kind === 'deleted'
      const paths = [event.resourceId, event.previousPath, ...(event.resourceIds ?? [])]
      const affected = paths.some(path => path === active.path || (structural && path && (path === '/' || active.path.startsWith(path + '/'))))
      if (affected) void refresh(structural)
    })
    window.addEventListener('focus', focus)
    return () => { clearInterval(timer); dispose(); window.removeEventListener('focus', focus) }
  }, [])
  const performMutation = async <T,>(operation: () => Promise<T>): Promise<T | null> => {
    if (busy.current || !ready.current) return null
    if (!await settleBeforeMutation()) return null
    lock(true); generation.current++
    try { return await flush() ? await operation() : null }
    finally { lock(false) }
  }
  const session = document?.session
  const status = session?.status ?? 'loading'
  const labels = { loading: '正在加载…', clean: document?.path ? '已保存' : '草稿已保留', dirty: '尚未保存', saving: '保存中…', conflict: '内容冲突', error: '保存失败 · 点击重试' }
  return { isTransitionBlocked, lock, busy: isBusy || Boolean(session && !session.loaded), startupReady, performMutation, content: session?.value ?? '', count: session?.contentCount ?? 0, baselineCount: session?.baselineCount ?? 0, editRevision: session?.editRevision ?? 0, sessionId: session ? JSON.stringify([session.root, session.key]) : 'loading', activeFilePath: document?.path ?? null, change, open, flush, changeProject, saveAs, relocate, status: labels[status], saveState: status, conflict: session?.conflict ?? null, resolveConflict, setComposing: (composing: boolean) => current.current?.session.setComposing(composing) }
}
