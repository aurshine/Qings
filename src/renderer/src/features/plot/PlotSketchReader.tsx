import { SKETCH_TYPES } from '../../../../shared/sketch-types'
import { usePlotSketch, usePlotSearch } from './plot-resources'
import { PlotContinuousReading } from './PlotContinuousReading'
import { plotChainSketches } from '../../../../shared/plot-library'
import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, GitBranch, List, Search } from 'lucide-react'
import { Button, Input } from '../../components/ui/controls'
import { MarkdownReading } from '../../components/MarkdownReading'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { writingCanvasStyle, writingLayoutStyle } from '../../components/writing-layout'
import type { PlotSketchLibrary } from '../../global'
import { displayTitle } from './plot-view-model'
import './plot-sketch-workspace.css'

interface Props {
  rootPath: string
  library: ProjectResourceSnapshot<PlotSketchLibrary> | null
  active?: boolean
}

// The companion has its own navigation and never mounts a saving editor.
export function PlotSketchReader({ rootPath, library, active = true }: Props) {
  const listScrollRef = useRef<HTMLDivElement>(null)
  const listTop = useRef(0)
  const frozenLibrary = useRef(library)
  if (active) frozenLibrary.current = library
  library = frozenLibrary.current
  const { preferences: savedPreferences } = useWritingPreferences(rootPath)
  const visiblePreferences = useRef(savedPreferences)
  if (active) visiblePreferences.current = savedPreferences
  const preferences = visiblePreferences.current
  const [chainId, setChainId] = useState<string | null>(null)
  const [sketchId, setSketchId] = useState<string | null>(null)
  const selectSketch = (id: string) => {
    if (!sketchId && listScrollRef.current) listTop.current = listScrollRef.current.scrollTop
    setSketchId(id)
  }
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('全部')
  const [continuous, setContinuous] = useState(false)
  const setListNode = useCallback((node: HTMLDivElement | null) => {
    listScrollRef.current = node
    if (node) node.scrollTop = listTop.current
  }, [])
  useLayoutEffect(() => {
    if (active && !sketchId && listScrollRef.current) listScrollRef.current.scrollTop = listTop.current
  }, [active, sketchId])
  const selected = useMemo(() => library?.projectRef === rootPath ? library.sketches.find(item => item.id === sketchId && item.chainId === chainId) : undefined, [library, rootPath, sketchId, chainId])
  const { detail: sketch, error } = usePlotSketch(rootPath, selected, active)
  const selectedBody = useMemo(() => sketch?.content ?? '', [sketch?.content])
  const search = usePlotSearch(rootPath, chainId ? query : '', library?.revision, active)
  const { chain, sketchesById, sequence, positions } = useMemo(() => {
    const chain = library?.chains.find(item => item.id === chainId)
    const sequence = library && chain ? plotChainSketches(library, chain.id) : []
    return { chain, sequence, sketchesById: new Map(library?.sketches.map(sketch => [sketch.id, sketch])), positions: new Map(sequence.map((sketch, index) => [sketch.id, index])) }
  }, [library, chainId])
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleChains = useMemo(() => library?.chains.filter(item => item.title.toLocaleLowerCase().includes(normalizedQuery)) ?? [], [library, normalizedQuery])
  const visibleSketches = useMemo(() => sequence.filter(item => (typeFilter === '全部' || item.type === typeFilter)
    && (!normalizedQuery || item.title.toLocaleLowerCase().includes(normalizedQuery) || item.type.includes(normalizedQuery) || (search.ids?.has(item.id) ?? false))), [sequence, typeFilter, normalizedQuery, search.ids])

  if (!rootPath) return <div className="plot-reader-empty">请先打开项目目录</div>
  if (!library || library.projectRef !== rootPath || library.resourceId !== 'plot-library') return <div className="plot-reader-empty" role="status">正在加载剧情草图…</div>

  const currentIndex = sketch ? positions.get(sketch.id) ?? -1 : -1
  const previous = currentIndex > 0 ? sequence[currentIndex - 1] : null
  const next = currentIndex >= 0 ? sequence[currentIndex + 1] : null
  const selectChain = (id: string | null) => {
    setChainId(id)
    setSketchId(null)
    setQuery('')
    setTypeFilter('全部')
    setContinuous(false)
    listTop.current = 0
  }

  return <section className="plot-reader" aria-label="剧情草图阅读侧栏" data-level={sketch ? 'sketch' : chain ? 'chain' : 'chains'}>
    <header className="plot-reader-header">
      {chain ? <Button className="plot-reader-back" onClick={() => selected ? setSketchId(null) : selectChain(null)}>
        <ArrowLeft size={14} /><span className="truncate">{selected ? `返回“${chain.title}”` : '返回剧情链'}</span>
      </Button> : <div className="plot-reader-heading"><GitBranch size={16} /><h1>剧情链</h1><span className="plot-filter-count">{visibleChains.length}</span></div>}
    </header>

    {selected && !sketch && <div className="plot-reader-empty" role="status">{error || '正在加载草图…'}</div>}
    {sketch && <div className="plot-sketch-scroll min-h-0 flex-1 overflow-hidden">
      <article key={sketch.id} className="plot-sketch-document flex h-full min-h-0 w-full flex-col" style={writingCanvasStyle(preferences)}>
        <div className="plot-sketch-document-head" style={writingLayoutStyle(selectedBody, preferences)}>
          <div className="plot-sketch-heading-row"><h1 className="plot-sketch-title">{displayTitle(sketch)}</h1><span className="plot-sketch-type">{sketch.type}</span></div>
        </div>
        <MarkdownReading content={selectedBody ? sketch.content : '*这张草图还没有内容。*'} preferences={preferences} label="草图阅读视图" />
        <footer className="plot-sketch-footer plot-reader-footer">
          <Button disabled={!previous} onClick={() => previous && setSketchId(previous.id)} aria-label="上一张草图"><ArrowLeft size={14} /><span className="truncate">{previous ? displayTitle(previous) : '已经是第一张'}</span></Button>
          <span className="text-xs aw-text-muted">{currentIndex + 1} / {sequence.length}</span>
          <Button disabled={!next} onClick={() => next && setSketchId(next.id)} aria-label="下一张草图"><span className="truncate">{next ? displayTitle(next) : '已经是最后一张'}</span><ArrowRight size={14} /></Button>
        </footer>
      </article>
    </div>}
    <div className="plot-reader-chain-view" style={{ display: selected ? 'none' : undefined }}>
      {chain && <>
        <div className="plot-type-filters" role="group" aria-label="草图类型筛选">{['全部', ...SKETCH_TYPES].map(type => <Button key={type} aria-pressed={typeFilter === type} onClick={() => setTypeFilter(type)}>{type}</Button>)}</div>
        <div className="plot-reader-scope">
          <div className="plot-reader-heading"><h1 className="truncate">{chain.title}</h1><span className="plot-filter-count" aria-label="当前草图数量">{visibleSketches.length}</span></div>
          {sequence.length > 0 && <Button className="writing-button" aria-pressed={continuous} onClick={() => setContinuous(value => !value)}>{continuous ? <List size={14} /> : <BookOpen size={14} />}<span>{continuous ? '草图列表' : '连续阅读'}</span></Button>}
        </div>
      </>}
      <div className="plot-reader-search"><label className="aw-search-field"><Search size={14} className="aw-text-muted" /><Input value={query} onChange={event => setQuery(event.target.value)} placeholder={chain ? '搜索标题、正文或类型' : '搜索剧情链'} /></label></div>
      <div className="plot-reader-list" key={chain?.id ?? 'chains'} ref={setListNode} onScroll={event => { if (active && !selected && event.currentTarget.clientHeight > 0) listTop.current = event.currentTarget.scrollTop }}>
        {!chain ? <>
          {visibleChains.map(item => <Button key={item.id} className="plot-reader-chain" data-chain-id={item.id} onClick={() => selectChain(item.id)}>
            <GitBranch size={18} className="aw-text-muted" /><span className="min-w-0 flex-1"><strong className="block truncate">{item.title}</strong><span className="text-xs aw-text-muted">{item.sketchIds.filter(id => sketchesById.has(id)).length} 张草图</span></span><ChevronRight size={16} className="aw-text-muted" />
          </Button>)}
          {!visibleChains.length && <p className="plot-reader-empty">{query.trim() ? '没有匹配的剧情链' : '还没有剧情链'}</p>}
        </> : <>
          {continuous ? <PlotContinuousReading rootPath={rootPath} sketches={visibleSketches} preferences={preferences} scrollElement={listScrollRef} active={active && !sketchId} onSelect={selectSketch} /> : visibleSketches.map(item => <div key={item.id} data-sketch-id={item.id} className="plot-card rounded-2xl border" style={{ borderColor: 'var(--aw-border)', backgroundColor: 'var(--aw-panel-bg)' }}>
            <Button className="plot-card-content h-full w-full" onClick={() => selectSketch(item.id)}>
              <span className="plot-card-heading"><span className="plot-card-number">{String((positions.get(item.id) ?? 0) + 1).padStart(2, '0')}</span><span className="plot-card-title">{displayTitle(item)}</span><span className="plot-card-type" data-type={item.type}>{item.type}</span></span>
              <span className="plot-card-excerpt">{item.excerpt || '这张草图还没有内容。'}</span>
            </Button>
          </div>)}
          {!visibleSketches.length && <p className="plot-reader-empty">{query.trim() || typeFilter !== '全部' ? '没有符合筛选条件的草图' : '这条剧情链还是空的'}</p>}
        </>}
      </div>
    </div>
  </section>
}
