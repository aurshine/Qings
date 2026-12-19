import { useLayoutEffect, useRef, useState } from 'react'
import { Check, MessageSquareText, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import type { ManuscriptAnnotation } from '../../../../shared/manuscript-annotations'
import { Button, IconButton, Input, SaveStatus, SegmentedControl, Textarea } from '../../components/ui/controls'
import { Dialog } from '../../components/ui/Dialog'
import type { Annotations } from './useAnnotations'
import './annotations.css'

interface Props {
  open: boolean
  notes: Annotations
  path: string | null
  onJump: (item: ManuscriptAnnotation) => void
  onAttach: (items: ManuscriptAnnotation[]) => void
}

export function AnnotationPanel({ open, notes, path, onJump, onAttach }: Props) {
  const [filter, setFilter] = useState<'pending' | 'resolved'>('pending')
  const [checked, setChecked] = useState<string[]>([])
  const [edits, setEdits] = useState(new Map<string, string>())
  const [removing, setRemoving] = useState<ManuscriptAnnotation[]>([])
  const [active, setActive] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const { session, request } = notes
  const visible = !open ? [] : notes.items.filter(item => item.resolved === (filter === 'resolved')).sort((a, b) =>
    Number(b.path === path) - Number(a.path === path) || a.path.localeCompare(b.path, 'zh-CN', { numeric: true }) || a.from - b.from)
  const drafts = open && filter === 'pending' ? notes.drafts : []
  const rows = [...drafts, ...visible]
  const drafting = edits.size > 0 || notes.drafts.length > 0
  const selectable = visible.filter(item => !edits.has(item.id))
  const selectedIds = new Set(checked)
  const selected = selectable.filter(item => selectedIds.has(item.id))
  const all = selectable.length > 0 && selected.length === selectable.length
  const switchFilter = (value: typeof filter) => { setFilter(value); setChecked([]) }

  useLayoutEffect(() => {
    if (!open || !request) return
    const status = notes.items.find(item => item.id === request.id)?.resolved ? 'resolved' : 'pending'
    if (filter !== status) { switchFilter(status); return }
    const target = Array.from(list.current?.children ?? []).find(node => node.getAttribute('data-id') === request.id)
    setActive(request.id)
    target?.scrollIntoView({ block: 'nearest' })
    target?.querySelector('textarea')?.focus()
    notes.dismiss()
  }, [open, request, filter])

  const edit = (id: string, text: string) => setEdits(previous => new Map(previous).set(id, text))
  const finish = (item: ManuscriptAnnotation, save: boolean) => {
    const comment = edits.get(item.id)?.trim()
    if (save) {
      if (!comment) return
      notes.save({ ...item, comment })
    } else if (!item.comment) notes.discardDraft(item.id)
    setEdits(previous => {
      const next = new Map(previous)
      next.delete(item.id)
      return next
    })
  }
  const uncheck = (id: string) => setChecked(previous => previous.filter(value => value !== id))

  return <section className="annotation-panel" aria-label="正文批注">
    <div className="annotation-tools">
      <SegmentedControl label="批注状态" value={filter} onChange={switchFilter} options={[
        { value: 'pending', label: '待处理' }, { value: 'resolved', label: '已处理' },
      ]} />
      <SaveStatus error={notes.failed} loading={!session?.loaded} saving={session?.saving} dirty={session?.dirty || drafting}>
        {notes.failed ? session?.loaded ? '批注保存失败' : '批注读取失败' : drafting ? '草稿未保存' : undefined}
      </SaveStatus>
    </div>
    <div className="annotation-list" ref={list}>
      {session?.loaded && !rows.length && <div className="annotation-empty"><MessageSquareText size={26} strokeWidth={1.4} />{filter === 'pending' ? '暂无待处理批注' : '暂无已处理批注'}</div>}
      {rows.map(item => {
        const creating = !item.comment
        const editing = creating || edits.has(item.id)
        const text = edits.get(item.id) ?? ''
        return <article key={item.id} data-id={item.id} aria-current={active === item.id} className="annotation-item">
          <header>
            {!editing && <Input type="checkbox" checked={selectedIds.has(item.id)} aria-label={`勾选批注 ${item.comment}`}
              onChange={event => event.target.checked ? setChecked([...checked, item.id]) : uncheck(item.id)} />}
            <span className="truncate">{item.path.slice('/fiction/'.length).replace(/\.md$/i, '')}</span>
            <span className="shrink-0">{item.detached ? '原文已失联' : `第 ${item.line} 行 · ${item.column} 列`}</span>
          </header>
          <Button className="annotation-quote" disabled={item.detached} onClick={() => { setActive(item.id); onJump(item) }}>{item.quote}</Button>
          {item.original !== item.quote && <details><summary>批注时原文</summary>{item.original}</details>}
          {editing ? <div className="annotation-editor">
            <Textarea rows={3} aria-label="批注内容" value={text} placeholder="写下修改意见…"
              onChange={event => edit(item.id, event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                if (event.key === 'Escape') { event.preventDefault(); finish(item, false) }
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finish(item, true) }
              }} />
            <div>
              <Button onClick={() => finish(item, false)}>取消</Button>
              <Button variant="primary" disabled={!text.trim()} onClick={() => finish(item, true)}>保存批注</Button>
            </div>
          </div> : <>
            <p>{item.comment}</p>
            <footer>
              <Button onClick={() => { uncheck(item.id); notes.save({ ...item, resolved: !item.resolved }) }}>
                {item.resolved ? <RotateCcw size={14} /> : <Check size={14} />}{item.resolved ? '重新打开' : '标为已处理'}
              </Button>
              <IconButton label="编辑批注" onClick={() => { uncheck(item.id); edit(item.id, item.comment); notes.reveal(item.id) }}><Pencil /></IconButton>
              <IconButton label="删除批注" onClick={() => setRemoving([item])}><Trash2 /></IconButton>
            </footer>
          </>}
        </article>
      })}
    </div>
    {selectable.length > 0 && <div className="annotation-actions">
      <label><Input type="checkbox" checked={all} aria-label="全选批注" onChange={() => setChecked(all ? [] : selectable.map(item => item.id))} />全选 ({selectable.length})</label>
      {selected.length > 0 && <Button variant="danger" onClick={() => setRemoving(selected)}>删除所选</Button>}
      <Button variant="primary" disabled={!selected.length} onClick={() => { onAttach(selected); setChecked([]) }}>
        交给助手{selected.length > 0 && ` (${selected.length})`}
      </Button>
    </div>}
    <Dialog open={removing.length > 0} title={removing.length > 1 ? `删除选中的 ${removing.length} 条批注？` : '删除这条批注？'}
      role="alertdialog" onClose={() => setRemoving([])} footer={<>
      <Button onClick={() => setRemoving([])}>取消</Button>
      <Button variant="danger" onClick={() => {
        const ids = new Set(removing.map(item => item.id))
        notes.remove(ids)
        setChecked(previous => previous.filter(id => !ids.has(id)))
        setRemoving([])
      }}>确认删除</Button>
    </>}>{removing.length > 1 ? '删除后无法撤销。' : removing[0]?.comment}</Dialog>
  </section>
}
