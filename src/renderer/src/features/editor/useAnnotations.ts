import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EditorState, Text, type ChangeDesc } from '@codemirror/state'
import { ANNOTATIONS_KEY, validAnnotations, type AnnotationSnapshot, type ManuscriptAnnotation } from '../../../../shared/manuscript-annotations'
import { useRecoverableSave } from '../../hooks/useRecoverableSave'
import { externalDocumentChanges } from '../../components/markdown-editor/external-changes'
import { trackAnnotation } from '../../components/markdown-editor/annotation-state'
import { showError } from '../../utils/toastManager'

const empty: ManuscriptAnnotation[] = []

export function useAnnotations(root: string | null, path: string | null, content: string, openPanel: () => void) {
  const [source, setSource] = useState<{ root: string; snapshot: AnnotationSnapshot | null }>()
  const [request, setRequest] = useState<{ id: string } | null>(null)
  const [drafts, setDrafts] = useState<ManuscriptAnnotation[]>(empty)
  useEffect(() => {
    setRequest(null)
    setDrafts(empty)
    setSource(undefined)
    if (!root) return
    let active = true
    window.electronAPI.readAnnotations(root).then(snapshot => {
      if (active) setSource({ root, snapshot })
    }).catch(error => {
      if (!active) return
      setSource({ root, snapshot: null })
      showError('读取正文批注失败', error)
    })
    return () => { active = false }
  }, [root])
  const initial = source?.root === root ? source.snapshot : null
  const session = useRecoverableSave(root, ANNOTATIONS_KEY, initial, async (value, version) => ({
    value, version: await window.electronAPI.saveAnnotations(root!, { value, version }),
  }), 450, false, validAnnotations)
  const items = session?.loaded ? session.value : empty
  // Unsaved excerpts move with the manuscript, but remain outside persistence and chat.
  const current = useMemo(() => [...items, ...drafts].filter(item => item.path === path), [items, drafts, path])
  const change = (transform: (item: ManuscriptAnnotation) => ManuscriptAnnotation) => {
    if (!session?.loaded) return
    const apply = (values: ManuscriptAnnotation[]) => {
      if (!values.length) return values
      const next = values.map(transform)
      return next.some((item, index) => item !== values[index]) ? next : values
    }
    const next = apply(session.value)
    if (next !== session.value) session.change(next)
    setDrafts(apply)
  }
  const last = useRef<{ root: string | null; path: string | null; content: string } | null>(null)
  const track = (doc: Text, changes: ChangeDesc | undefined, source: string) => {
    if (!current.length) return
    last.current = { root, path, content: source }
    change(item => item.path === path ? trackAnnotation(item, doc, changes) : item)
  }
  // The manuscript session also receives external edits with the editor unmounted.
  // Mounted editors supply the precise transaction before this layout effect runs.
  useLayoutEffect(() => {
    const previous = last.current
    if (!session?.loaded || !path || !current.length) { last.current = null; return }
    const before = previous?.root === root && previous.path === path ? previous.content : undefined
    if (before === content) return
    const doc = Text.of(content.split(/\r\n?|\n/))
    const changes = before === undefined ? undefined : externalDocumentChanges(EditorState.create({ doc: before }), doc)
    track(doc, changes, content)
  }, [root, path, content, session?.loaded, current.length])

  useEffect(() => {
    if (!session?.loaded) return
    return window.electronAPI.onAiResourceChanged(event => {
      if (event.projectRef !== root || event.scope !== 'workspace') return
      const oldPath = event.kind === 'deleted' ? event.path : event.previousPath
      if (!oldPath?.startsWith('/fiction/')) return
      change(item => {
        if (item.path !== oldPath && !item.path.startsWith(oldPath + '/')) return item
        return event.kind === 'deleted' ? { ...item, detached: true }
          : { ...item, path: event.resourceId + item.path.slice(oldPath.length) }
      })
    })
  }, [session, session?.loaded])

  const reveal = (id: string) => { setRequest({ id }); openPanel() }
  const discardDraft = (id: string) => setDrafts(previous => previous.filter(item => item.id !== id))
  return {
    items, drafts, current, request, session, discardDraft,
    failed: source?.root === root && !initial || Boolean(session?.error || session?.recoveryError || session?.conflict),
    add: (draft: ManuscriptAnnotation) => {
      const existing = drafts.find(item => !item.detached && item.path === draft.path && item.from === draft.from && item.quote === draft.quote)
      if (!existing) setDrafts(previous => [draft, ...previous])
      reveal(existing?.id ?? draft.id)
    },
    reveal,
    dismiss: () => setRequest(null),
    save: (item: ManuscriptAnnotation) => {
      if (!session?.loaded) return
      if (session.value.some(note => note.id === item.id)) {
        change(note => note.id === item.id ? { ...note, comment: item.comment, resolved: item.resolved } : note)
      } else {
        discardDraft(item.id)
        session.change([...session.value, item])
        reveal(item.id)
      }
    },
    remove: (ids: ReadonlySet<string>) => session?.change(session.value.filter(note => !ids.has(note.id))),
    track,
  }
}

export type Annotations = ReturnType<typeof useAnnotations>
