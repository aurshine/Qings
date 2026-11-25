import { usePlotDragOrder } from './usePlotDragOrder'
import { useContextMenu } from '../../components/ui/ContextMenu'
import { SelectedPlotSketchEditor } from './PlotSketchEditor'
import { InsertControl } from './PlotSketchControls'
import { SketchContextMenu } from './SketchContextMenu'
import { displayTitle, nextSketchTitle } from './plot-view-model'
import { SKETCH_TYPES } from '../../../../shared/sketch-types'
import { acceptPlotCommit } from './plot-library-store'
import { plotChainSketches } from '../../../../shared/plot-library'
import type { PlotCommitReply } from '../../../../shared/app-contracts'
import { usePlotSearch } from './plot-resources'
import { PlotContinuousReading } from './PlotContinuousReading'
import { plotDigest } from './plot-resources'
import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import { Button, Input } from '../../components/ui/controls'
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { settleEditorInputs } from '../../hooks/editor-input'
import { TITLE_MAX_LENGTH } from '../../../../shared/title-constants'
import { BookOpen, FileText, GripVertical, Link, List, Plus, Search } from 'lucide-react'
import type { PlotSketchSummary, PlotSketchLibrary } from '../../global'
import { showError, showToast } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import type { PlotSketchScope } from './PlotSketchExplorer'
import type { PlotSketchSelection } from './usePlotNavigation'
import './plot-sketch-workspace.css'

interface PlotSketchWorkspaceProps {
  rootPath: string
  bgImage?: string | null
  library: ProjectResourceSnapshot<PlotSketchLibrary> | null
  scope: PlotSketchScope
  selection: PlotSketchSelection | null
  onSketchSelect: (sketchId: string | null) => void
  onSketchRename: (previous: string, id: string) => void
}


function getScopedSketches(library: PlotSketchLibrary, scope: PlotSketchScope): PlotSketchSummary[] {
  return scope.kind === 'chain' ? plotChainSketches(library, scope.chainId) : library.sketches
}

export const PlotSketchWorkspace: React.FC<PlotSketchWorkspaceProps> = ({
  rootPath,
  bgImage = null,
  library,
  scope,
  selection,
  onSketchSelect: navigateToSketch,
  onSketchRename,
}) => {
  const selectedSketchId = selection?.id ?? null
  const [savingSketch, setSavingSketch] = useState<{ editorId: number; sketch: PlotSketchSummary } | null>(null)
  const { preferences } = useWritingPreferences(rootPath)
  const [query, setQuery] = useState('')
  const search = usePlotSearch(rootPath, query, library?.revision)
  const [typeFilter, setTypeFilter] = useState('全部')
  const [readingMode, setReadingMode] = useState(false)
  const [insertIndex, setInsertIndex] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const menu = useContextMenu<string>(rootPath)
  const contextMenu = menu.menu
  const [pendingDeleteSketch, setPendingDeleteSketch] = useState<PlotSketchSummary | null>(null)
  const listScrollRef = useRef<HTMLDivElement>(null)
  const activeChain = scope.kind === 'chain' ? library?.chains.find(chain => chain.id === scope.chainId) : null
  const { draggedId, dragInsertIndex, setDragInsertIndex, startDragging, updateDragPosition, updateGapPosition, dropDraggedAt, finishDragging, autoScrollWhileDragging } = usePlotDragOrder(
    activeChain, !busy && !query.trim() && typeFilter === '全部', listScrollRef,
    ids => setChainOrder(ids), () => { menu.close(); setInsertIndex(null) },
    `${rootPath}:${scope.kind}:${scope.kind === 'chain' ? scope.chainId : ''}`,
  )
  const listTop = useRef(0)
  const onSketchSelect = async (id: string | null) => {
    try { await settleEditorInputs() } catch (error) { showError('请先完成输入法候选，再切换草图', error); return }
    // Measurement can adjust native scroll before its event is delivered.
    // Capture the actual position at navigation, not just the last scroll event.
    if (id && !selectedSketchId && listScrollRef.current) listTop.current = listScrollRef.current.scrollTop
    navigateToSketch(id)
  }
  const listWasShown = useRef(!selectedSketchId)
  if (!selectedSketchId) listWasShown.current = true
  const setListNode = useCallback((node: HTMLDivElement | null) => {
    listScrollRef.current = node
    if (node) node.scrollTop = listTop.current
  }, [])
  useLayoutEffect(() => {
    if (!selectedSketchId && listScrollRef.current) listScrollRef.current.scrollTop = listTop.current
  }, [selectedSketchId])

  useEffect(() => {
    setQuery('')
    setReadingMode(false)
    setInsertIndex(null)
    menu.close()
    listTop.current = 0
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0
  }, [scope.kind, scope.kind === 'chain' ? scope.chainId : null])

  if (!rootPath) {
    return <div className="flex h-full w-full items-center justify-center text-sm aw-text-muted">请先打开项目目录</div>
  }
  if (!library || library.projectRef !== rootPath || library.resourceId !== 'plot-library') {
    return <div className="flex h-full w-full items-center justify-center text-sm aw-text-muted">正在加载剧情草图…</div>
  }

  const scopedSketches = getScopedSketches(library, scope)
  // The IPC notification can replace the old address before the save reply arrives.
  const selectedSketch = library.sketches.find(sketch => sketch.id === selectedSketchId)
    ?? (savingSketch?.editorId === selection?.editorId ? savingSketch?.sketch : undefined)

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleSketches = scopedSketches.filter(sketch => {
    if (typeFilter !== '全部' && sketch.type !== typeFilter) return false
    if (!normalizedQuery) return true
    return sketch.title.toLocaleLowerCase().includes(normalizedQuery) || sketch.type.includes(normalizedQuery) || (search.ids?.has(sketch.id) ?? false)
  })
  const otherSketches = library.sketches.filter(sketch => sketch.chainId !== activeChain?.id)

  const runMutation = async (failure: string, operation: () => Promise<PlotCommitReply>, onSuccess: (result: ReturnType<typeof acceptPlotCommit>) => void) => {
    setBusy(true)
    try {
      const result = acceptPlotCommit(await operation(), rootPath)
      onSuccess(result)
    } catch (error) {
      showError(failure, error)
    } finally { setBusy(false) }
  }

  const createAt = async (position?: number) => {
    if (!activeChain) { showToast('info', '请先在左侧选择或新建剧情链'); return }
    await runMutation('创建剧情草图失败', () => window.electronAPI.plotSketchCreate(rootPath, {
      chainId: activeChain.id, title: nextSketchTitle(library, activeChain.id), content: '', type: '剧情', position,
    }), result => { setInsertIndex(null); onSketchSelect(result.sketch!.id) })
  }

  const setChainOrder = async (orderedSketchIds: string[]) => {
    if (!activeChain) return
    await runMutation('更新剧情链顺序失败', async () => window.electronAPI.plotSketchSetChainOrder(rootPath, {
      chainId: activeChain.id, expectedDigest: await plotDigest(activeChain), orderedSketchIds,
    }), () => setInsertIndex(null))
  }

  const insertExisting = async (sketchId: string, position: number) => {
    if (!activeChain) return
    const order = [...activeChain.sketchIds]
    order.splice(position, 0, sketchId)
    await setChainOrder(order)
  }

  const moveSketch = async (sketch: PlotSketchSummary, targetChainId: string) => {
    const target = library.chains.find(chain => chain.id === targetChainId)
    if (!target || sketch.chainId === targetChainId) return
    await runMutation('移动剧情草图失败', async () => window.electronAPI.plotSketchSetChainOrder(rootPath, {
      chainId: target.id, expectedDigest: await plotDigest(target),
      orderedSketchIds: [...target.sketchIds.filter(id => id !== sketch.id), sketch.id],
    }), () => showToast('info', '草图已移动到目标剧情链'))
  }

  const duplicateSketch = (sketch: PlotSketchSummary) => runMutation('复制剧情草图失败', async () => {
    const sourceIndex = library.chains.find(item => item.id === sketch.chainId)?.sketchIds.indexOf(sketch.id) ?? -1
    return window.electronAPI.plotSketchCreate(rootPath, {
      title: `${Array.from(displayTitle(sketch)).slice(0, TITLE_MAX_LENGTH - 3).join('')} 副本`, content: '', copyFrom: sketch.path,
      chainId: sketch.chainId, position: sourceIndex >= 0 ? sourceIndex + 1 : undefined,
    })
  }, result => { onSketchSelect(result.sketch!.id); showToast('info', '草图副本已创建') })

  const deleteSketchFromList = (sketch: PlotSketchSummary) => runMutation('删除剧情草图失败', async () => window.electronAPI.plotSketchDelete(rootPath, {
    id: sketch.id, expectedDigest: await plotDigest(sketch),
  }), () => { setPendingDeleteSketch(null); showToast('info', '剧情草图已删除') })

  const dragSourceIndex = activeChain?.sketchIds.indexOf(draggedId ?? '') ?? -1
  const effectiveDropIndex = dragInsertIndex === dragSourceIndex || dragInsertIndex === dragSourceIndex + 1 ? null : dragInsertIndex
  const canDrag = Boolean(activeChain) && !busy && !query.trim() && typeFilter === '全部'

  const scopeTitle = activeChain?.title ?? (typeFilter === '全部' ? '全部草图' : `${typeFilter}草图`)

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {selection && selectedSketch && <SelectedPlotSketchEditor key={selection.editorId} editorId={String(selection.editorId)} rootPath={rootPath} bgImage={bgImage}
        preferences={preferences} sketch={selectedSketch} library={library} sequence={getScopedSketches(library, { kind: 'chain', chainId: selectedSketch.chainId })}
        onSelect={onSketchSelect} onRename={onSketchRename}
        onSaving={sketch => setSavingSketch(current => sketch ? { editorId: selection.editorId, sketch }
          : current?.editorId === selection.editorId ? null : current)} />}
      {listWasShown.current && <div className="flex h-full min-h-0 w-full flex-col" style={{ display: selectedSketch ? 'none' : undefined }} inert={Boolean(selectedSketch)}>
      <header className="plot-sketch-toolbar flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b px-6" style={{ borderColor: 'var(--aw-border-soft)' }}>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            {activeChain ? <Link size={15} className="aw-text-muted" /> : <FileText size={15} className="aw-text-muted" />}
            <h1 className="truncate text-sm font-semibold">{scopeTitle}</h1>
            <span className="plot-filter-count" aria-label="当前草图数量" aria-live="polite">{visibleSketches.length}</span>
          </div>
          <div className="plot-type-filters" role="group" aria-label="草图类型筛选">{['全部', ...SKETCH_TYPES].map(item => <Button type="button" key={item} onClick={() => setTypeFilter(item)} aria-pressed={typeFilter === item}>{item}</Button>)}</div>
        </div>
        <div className="flex items-center gap-1">
          {activeChain && scopedSketches.length > 0 && (
            <Button
              className="aw-button"
              onClick={() => setReadingMode(value => !value)}
            >
              {readingMode ? <List size={14} /> : <BookOpen size={14} />}
              {readingMode ? '编排' : '连续阅读'}
            </Button>
          )}
          {activeChain && <Button variant="primary" className="aw-button" disabled={busy} onClick={() => void createAt(activeChain.sketchIds.length)}>
            <Plus size={14} />新建草图
          </Button>}
        </div>
      </header>

      <div className="px-6 py-2">
        <label className="aw-search-field mx-auto max-w-4xl">
          <Search size={14} className="aw-text-muted" />
          <Input className="flex-1" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索标题、正文或类型" />
        </label>
      </div>

      <div
        ref={setListNode}
        onScroll={event => { if (!selectedSketch && event.currentTarget.clientHeight > 0) listTop.current = event.currentTarget.scrollTop }}
        className="plot-sketch-list min-h-0 flex-1 overflow-y-auto px-6 py-6"
        onDragOver={autoScrollWhileDragging}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragInsertIndex(null) }}
      >
        <div className="mx-auto w-full max-w-4xl">
          {readingMode && activeChain ? (
            <PlotContinuousReading fullPage active={!selectedSketch} rootPath={rootPath} sketches={visibleSketches} preferences={preferences} scrollElement={listScrollRef} onSelect={onSketchSelect} onContextMenu={(event, sketch) => { setInsertIndex(null); menu.bind(sketch.id).onContextMenu(event); }} />
          ) : (
            <div>
              {activeChain && !query.trim() && typeFilter === '全部' && (
                <InsertControl
                  open={insertIndex === 0}
                  otherSketches={otherSketches}
                  dragActive={Boolean(draggedId)}
                  dropActive={effectiveDropIndex === 0}
                  onToggle={() => setInsertIndex(insertIndex === 0 ? null : 0)}
                  onCreate={() => void createAt(0)}
                  onInsert={id => void insertExisting(id, 0)}
                  onDragOver={event => updateGapPosition(event, 0)}
                  onDrop={event => dropDraggedAt(event, 0)}
                />
              )}

              <div>
                {visibleSketches.map((sketch, index) => (
                  <React.Fragment key={sketch.id}>
                    <div
                      data-sketch-id={sketch.id}
                      draggable={canDrag}
                      onDragStart={event => startDragging(event, sketch.id)}
                      onDragEnd={finishDragging}
                      className={`plot-card group flex items-stretch transition-colors duration-150 ${draggedId === sketch.id ? 'aw-text-muted opacity-50' : ''}`}
                      style={{
                        cursor: canDrag ? (draggedId ? 'grabbing' : 'grab') : undefined,
                      }}
                      onDragOver={event => updateDragPosition(event, index)}
                      onDrop={event => {
                        const bounds = event.currentTarget.getBoundingClientRect()
                        dropDraggedAt(event, event.clientY < bounds.top + bounds.height / 2 ? index : index + 1)
                      }}
                      tabIndex={-1}
                      {...menu.bind(sketch.id)}
                    >
                      {activeChain && (
                        <div
                          className="flex w-9 flex-none cursor-grab touch-none select-none items-center justify-center opacity-0 transition-opacity hover:opacity-70 active:cursor-grabbing group-hover:opacity-40"
                        >
                          <GripVertical size={16} />
                        </div>
                      )}
                      <Button {...menu.bind(sketch.id)} className="plot-card-content" style={{ cursor: canDrag ? "inherit" : undefined }} onClick={() => onSketchSelect(sketch.id)}>
                        <span className="plot-card-heading">
                          {activeChain && <span className="plot-card-number">{String(index + 1).padStart(2, '0')}</span>}
                          <span className="plot-card-title">{displayTitle(sketch)}</span>
                          <span className="plot-card-type" data-type={sketch.type}>{sketch.type}</span>
                        </span>
                        <span className="plot-card-excerpt">{sketch.excerpt || '这张草图还没有内容。'}</span>
                      </Button>
                    </div>
                    {activeChain && !query.trim() && typeFilter === '全部' && (
                      <InsertControl
                        open={insertIndex === index + 1}
                        otherSketches={otherSketches}
                        dragActive={Boolean(draggedId)}
                        dropActive={effectiveDropIndex === index + 1}
                        onToggle={() => setInsertIndex(insertIndex === index + 1 ? null : index + 1)}
                        onCreate={() => void createAt(index + 1)}
                        onInsert={id => void insertExisting(id, index + 1)}
                        onDragOver={event => updateGapPosition(event, index + 1)}
                        onDrop={event => dropDraggedAt(event, index + 1)}
                      />
                    )}
                  </React.Fragment>
                ))}
              </div>

              {!busy && visibleSketches.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                    {activeChain ? <Link size={25} /> : <FileText size={25} />}
                  </span>
                  <div className="text-sm font-medium">{query.trim() || typeFilter !== '全部' ? '没有符合筛选条件的草图' : activeChain ? '这条剧情链还是空的' : '还没有草图'}</div>
                  <div className="mt-2 max-w-sm text-xs leading-6 aw-text-muted">
                    {activeChain ? '创建一张新草图，或从其他剧情链移入已有内容。' : '请先选择或新建剧情链，再记录想法。'}
                  </div>
                  {!query.trim() && (
                    <Button variant="primary" className="mt-5 flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs text-on-accent hover:bg-accent" onClick={() => void createAt(0)}>
                      <Plus size={14} />创建第一张草图
                    </Button>
                  )}
                </div>
              )}
              {busy && <div className="py-8 text-center text-xs aw-text-muted">正在更新剧情链…</div>}
            </div>
          )}
        </div>
      </div>

      </div>}
      {contextMenu && !selectedSketch && (() => {
        const sketch = library.sketches.find(item => item.id === contextMenu.target)
        if (!sketch) return null
        return (
          <SketchContextMenu
            key={contextMenu.instanceId}
            state={contextMenu}
            sketch={sketch}
            library={library}
            onClose={() => menu.close()}
            onOpen={() => onSketchSelect(sketch.id)}
            onDuplicate={() => void duplicateSketch(sketch)}
            onMove={chainId => void moveSketch(sketch, chainId)}
            onDelete={() => setPendingDeleteSketch(sketch)}
          />
        )
      })()}

      <ConfirmDialog
        visible={Boolean(pendingDeleteSketch)}
        title="删除剧情草图"
        message={`删除“${pendingDeleteSketch ? displayTitle(pendingDeleteSketch) : ''}”？此操作无法恢复。`}
        onConfirm={() => pendingDeleteSketch && void deleteSketchFromList(pendingDeleteSketch)}
        onCancel={() => setPendingDeleteSketch(null)}
      />
    </div>
  )
}
