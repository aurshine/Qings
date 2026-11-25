import { SKETCH_TYPES } from '../../../../shared/sketch-types'
import { acceptPlotCommit } from './plot-library-store'
import { loadPlotSketch, usePlotSketch } from './plot-resources'
import { Button, Input, SaveStatus, IconButton } from '../../components/ui/controls'
import React, { useEffect, useRef, useState } from 'react'
import { relocateDocumentSession, useRecoverableSave } from '../../hooks/useRecoverableSave'
import type { SavedValue } from '../../hooks/document-session'
import { TITLE_MAX_LENGTH, validateTitleLength } from '../../../../shared/title-constants'
import { ArrowLeft, ArrowRight, FilePlus2, Trash2 } from 'lucide-react'
import type { PlotSketch, PlotSketchSummary, PlotSketchLibrary } from '../../global'
import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import { showError, showToast } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import { MarkdownEditor } from '../../components/markdown-editor/MarkdownEditor'
import { writingLayoutStyle } from '../../components/writing-layout'
import { type WritingPreferences } from '../../../../shared/manuscript'
import { SketchSelect } from './PlotSketchControls'
import { displayTitle, nextSketchTitle, sketchTypeIcon } from './plot-view-model'

interface PlotSketchEditorProps {
  rootPath: string
  editorId: string
  bgImage?: string | null
  preferences: WritingPreferences
  sketch: PlotSketch
  library: ProjectResourceSnapshot<PlotSketchLibrary>
  sequence: PlotSketchSummary[]
  onSelect: (id: string | null) => void
  onRename: (previous: string, id: string) => void
  onSaving: (sketch: PlotSketchSummary | null) => void
}

type SketchValue = Pick<PlotSketch, 'title' | 'content' | 'type'>

export function SelectedPlotSketchEditor(props: Omit<PlotSketchEditorProps, 'sketch'> & { sketch: PlotSketchSummary }) {
  const { detail, failed } = usePlotSketch(props.rootPath, props.sketch, true, true)
  if (!detail) return failed ? null : <div className="plot-reader-empty" role="status">正在加载草图…</div>
  return <PlotSketchEditor {...props} summary={props.sketch} sketch={detail} />
}

const PlotSketchEditor: React.FC<PlotSketchEditorProps & { summary: PlotSketchSummary }> = ({
  rootPath,
  editorId,
  bgImage = null,
  preferences,
  sketch,
  summary,
  library,
  sequence,
  onSelect,
  onRename,
  onSaving,
}) => {
  const [creatingNext, setCreatingNext] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(false)
  const [titleComposing, setTitleComposing] = useState(false)
  const titleComposingRef = useRef(false)
  const mountedRef = useRef(true)
  const [remote, setRemote] = useState<PlotSketch | null>(null)
  const [openingPath] = useState(sketch.path)
  const [lastSave, setLastSave] = useState<{ revision: number; saved: SavedValue<SketchValue> } | null>(null)
  const initial = lastSave && (library.revision <= lastSave.revision || sketch.id !== summary.id || sketch.digest !== summary.digest)
    ? lastSave.saved : { value: { title: sketch.title, content: sketch.content, type: sketch.type }, version: sketch.digest }
  const document = useRecoverableSave<SketchValue>(rootPath, openingPath, initial, async (value, version, session) => {
    validateTitleLength(value.title.trim(), '草图标题')
    const path = session.key
    const baseline = session.baseline.value
    const renaming = value.title.trim() !== baseline.title
    if (renaming) onSaving(summary)
    try {
      const result = acceptPlotCommit(await window.electronAPI.plotSketchUpdate(rootPath, {
        path, title: value.title, expectedDigest: version,
        ...(value.content !== baseline.content ? { content: value.content } : {}),
        ...(value.type !== baseline.type ? { type: value.type } : {}),
      }), rootPath)
      if (!result.sketch) throw new Error('草图保存响应无效')
      const saved = { value: { title: result.sketch.title, content: value.content, type: result.sketch.type }, version: result.sketch.digest }
      if (mountedRef.current) setLastSave({ revision: result.delta.revision, saved })
      if (result.sketch.path !== path) {
        relocateDocumentSession(session, result.sketch.path)
        onRename(path, result.sketch.id)
      }
      return saved
    } finally {
      if (renaming) onSaving(null)
    }
  }, 800, titleComposing, value => {
    const draft = value as { title?: unknown; content?: unknown; type?: unknown } | null
    return !!draft && typeof draft.title === 'string' && typeof draft.content === 'string' && typeof draft.type === 'string'
  })
  const path = document?.key ?? sketch.path
  const { title, content, type } = document?.value ?? initial.value
  const saving = !!document?.saving
  const saveError = Boolean(document?.error || document?.conflict || document?.recoveryError)
  useEffect(() => {
    if (sketch.formatError) showError('草图格式有误，可编辑原文修复', sketch.formatError)
  }, [sketch.id, sketch.formatError])
  const setTitle = (value: string) => document?.change({ ...document.value, title: value })
  const setContent = (value: string) => document?.change({ ...document.value, content: value })
  const setType = (type: string) => document?.change({ ...document.value, type })
  const saveRef = useRef<() => Promise<void>>(async () => {})
  saveRef.current = async () => { if (!titleComposingRef.current) await document?.flush().catch(() => {}) }
  const inspectConflict = async () => {
    try {
      const current = await loadPlotSketch(rootPath, path)
      if (mountedRef.current) setRemote(current)
    } catch (error) { showError('读取磁盘版本失败', error) }
  }
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.target as HTMLElement)?.closest?.('.plot-sketch-editor')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 's') {
        event.preventDefault()
        void saveRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const currentIndex = sequence.findIndex(item => item.id === path)
  const previous = currentIndex > 0 ? sequence[currentIndex - 1] : null
  const next = currentIndex >= 0 && currentIndex < sequence.length - 1 ? sequence[currentIndex + 1] : null

  const handleDelete = async () => {
    try {
      await document?.flush()
      acceptPlotCommit(await window.electronAPI.plotSketchDelete(rootPath, {
        id: document?.key ?? path,
        expectedDigest: document?.baseline.version ?? sketch.digest,
      }), rootPath)
      if (document) document.rebase({ value: document.value, version: document.baseline.version }, true)
      onSelect(null)
      setPendingDelete(false)
      showToast('info', '剧情草图已删除')
    } catch (error) {
      showError('删除剧情草图失败', error)
    }
  }

  const activeChain = library.chains.find(chain => chain.id === sketch.chainId)
  const dirty = !!document?.dirty


  const createNextSketch = async () => {
    if (!activeChain || creatingNext) return
    setCreatingNext(true)
    try {
      await saveRef.current()
      if (document?.dirty) throw new Error('当前草图尚未成功保存，请稍后重试')
      const currentPosition = activeChain.sketchIds.indexOf(path)
      const result = acceptPlotCommit(await window.electronAPI.plotSketchCreate(rootPath, {
        chainId: activeChain.id,
        title: nextSketchTitle(library, activeChain.id), content: '', type: '剧情',
        position: currentPosition >= 0 ? currentPosition + 1 : activeChain.sketchIds.length,
      }), rootPath)
      onSelect(result.sketch!.id)
    } catch (error) {
      showError('创建下一张剧情草图失败', error)
    } finally {
      if (mountedRef.current) setCreatingNext(false)
    }
  }

  return (
    <div className="plot-sketch-editor flex h-full min-h-0 w-full flex-col">
      <header className="plot-sketch-toolbar flex min-h-14 items-center justify-between gap-4 border-b px-5" style={{ borderColor: 'var(--aw-border)', backgroundColor: 'var(--aw-panel-bg)' }}>
        <Button className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs aw-text-muted hover:bg-[var(--aw-hover-bg)] hover:opacity-100" onClick={() => onSelect(null)}>
          <ArrowLeft size={14} />
          返回{activeChain ? `“${activeChain.title}”` : '草图库'}
        </Button>
        <div className="plot-sketch-toolbar-actions flex items-center gap-3">
          <SaveStatus saving={saving} dirty={dirty} error={Boolean(saveError)} />
          {activeChain && (
            <Button
              className="flex items-center gap-1.5 rounded-lg border border-accent/25 bg-accent/10 px-3 py-2 text-xs font-medium text-accent transition-colors hover:border-accent/45 hover:bg-accent/20 disabled:cursor-wait disabled:opacity-45"
              disabled={creatingNext}
              onClick={() => void createNextSketch()}
            >
              <FilePlus2 size={14} />
              {creatingNext ? '创建中…' : '新建下一张'}
            </Button>
          )}
          <IconButton label="删除草图" className="rounded-lg p-2 text-danger aw-text-muted hover:bg-danger/10 hover:opacity-100" onClick={() => setPendingDelete(true)}>
            <Trash2 size={15} />
          </IconButton>
        </div>
      </header>

      <div className="plot-sketch-scroll min-h-0 flex-1 overflow-hidden">
        <article className="plot-sketch-document flex h-full min-h-0 w-full flex-col">
          <div className="plot-sketch-document-head" style={writingLayoutStyle(content, preferences)}>
            <div className="plot-sketch-heading-row">
              <Input
                  aria-label="草图标题"
                  className="plot-sketch-title-input placeholder:opacity-25"
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                  disabled={!document?.loaded}
                  onCompositionStart={() => { titleComposingRef.current = true; setTitleComposing(true) }}
                  onCompositionEnd={() => { titleComposingRef.current = false; setTitleComposing(false) }}
                  onBlur={() => void saveRef.current()}
                  aria-invalid={Boolean(saveError)}
                  placeholder={`无标题草图（最多 ${TITLE_MAX_LENGTH} 个字符）`}
                />
              <SketchSelect
                  ariaLabel="草图类型"
                  value={type}
                  layout="grid"
                  menuLabel="选择草图类型"
                  options={SKETCH_TYPES.map(option => ({
                    value: option,
                    label: option,
                    tone: 'blue',
                    icon: sketchTypeIcon(option),
                  }))}
                  onChange={setType}
                />
            </div>
            {saveError && <div className="mt-2 flex flex-wrap gap-2"><Button onClick={() => void saveRef.current()}>重试</Button><Button onClick={() => void inspectConflict()}>查看磁盘版本</Button></div>}
            {remote && document && <details open><summary>磁盘版本（可对照编辑区合并）</summary><p>{remote.title} · {remote.type}</p><pre className="whitespace-pre-wrap">{remote.content}</pre><Button onClick={() => { document.rebase({ value: { title: remote.title, content: remote.content, type: remote.type }, version: remote.digest }); setRemote(null) }}>保留本地文本并合并</Button><Button onClick={() => { document.rebase({ value: { title: remote.title, content: remote.content, type: remote.type }, version: remote.digest }, true); setRemote(null) }}>使用磁盘版本</Button></details>}
          </div>
          <MarkdownEditor sessionId={editorId} editRevision={document?.editRevision} onComposingChange={composing => document?.setComposing(composing)} content={content} onChange={setContent} preferences={preferences} rootPath={rootPath} filePath={path} bgImage={bgImage} readOnly={!document?.loaded} editorLabel="草图 Markdown 正文" onBlur={() => { if (dirty) void saveRef.current() }} />

          <footer className="plot-sketch-footer flex items-center justify-between border-t" style={{ borderColor: 'var(--aw-border)' }}>
            <Button
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs aw-text-muted hover:bg-[var(--aw-hover-bg)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-20"
              disabled={!previous}
              onClick={() => previous && onSelect(previous.id)}
            >
              <ArrowLeft size={14} />
              <span className="max-w-48 truncate">{previous ? displayTitle(previous) : '已经是第一张'}</span>
            </Button>
            <span className="text-xs aw-text-muted">
              {currentIndex >= 0 && sequence.length > 1 ? `${currentIndex + 1} / ${sequence.length}` : activeChain?.title ?? '其他剧情链草图'}
            </span>
            <Button
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs aw-text-muted hover:bg-[var(--aw-hover-bg)] hover:opacity-100 disabled:pointer-events-none disabled:opacity-20"
              disabled={!next}
              onClick={() => next && onSelect(next.id)}
            >
              <span className="max-w-48 truncate">{next ? displayTitle(next) : '已经是最后一张'}</span>
              <ArrowRight size={14} />
            </Button>
          </footer>
        </article>
      </div>

      <ConfirmDialog
        visible={pendingDelete}
        title="删除剧情草图"
        message={`删除“${displayTitle(sketch)}”？此操作无法恢复。`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setPendingDelete(false)}
      />
    </div>
  )
}
