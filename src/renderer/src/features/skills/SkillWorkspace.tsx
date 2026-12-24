import type { ProjectResourceSnapshot } from '../../../../shared/project-ref'
import type { SkillDocument } from '../../../../shared/app-contracts'
import { Button, IconButton, Input, SaveStatus, Textarea } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { Dialog } from '../../components/ui/Dialog'
import { MenuSurface } from '../../components/ui/Menu'
import React, { useEffect, useId, useRef, useState } from 'react'
import { BookOpen, Ellipsis, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import type { ManagedSkillDetail, SkillManagerPayload } from '../../global'
import { showError } from '../../utils/toastManager'
import ConfirmDialog from '../../components/ConfirmDialog'
import { useRecoverableSave, flushEditorSaves } from '../../hooks/useRecoverableSave'
import './skill-workspace.css'
import type { EditorCommand } from '../../components/markdown-editor/editor-contract'
import { MarkdownEditor } from '../../components/markdown-editor/MarkdownEditor'
import { MarkdownContent } from '../../components/MarkdownContent'
import { useWritingPreferences } from '../../hooks/useWritingPreferences'
import { settleEditorInputs } from '../../hooks/editor-input'

const input = 'w-full rounded-md border px-3 py-2 text-sm text-[var(--aw-fg)] outline-none disabled:opacity-60'
const MAX_SKILL_DESCRIPTION_LENGTH = 1024

interface SkillCreationDraft { name: string; description: string; content: string }
const emptyCreation = (): SkillCreationDraft => ({ name: '', description: '', content: '' })
const validCreation = (value: unknown) => !!value && typeof value === 'object' && typeof (value as SkillCreationDraft).name === 'string' && typeof (value as SkillCreationDraft).content === 'string' && typeof (value as SkillCreationDraft).description === 'string'

function SkillDescriptionField({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  return <label className="block text-sm aw-text-muted">用途与触发说明
    <Textarea className={`${input} mt-2`} rows={3} disabled={disabled} value={value} maxLength={MAX_SKILL_DESCRIPTION_LENGTH} onChange={event => onChange(event.target.value)} />
  </label>
}

function SkillCreation({ root, onCancel, onSaved }: { root: string; onCancel: () => void; onSaved: (name: string) => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const { preferences } = useWritingPreferences(root)
  const document = useRecoverableSave(root, 'skill:create', { value: emptyCreation(), version: '' }, async value => ({ value, version: '' }), 800, false, validCreation, true)
  const value = document?.value ?? emptyCreation()
  const create = async () => {
    if (!document?.loaded || saving) return
    try {
      await settleEditorInputs()
      const current = document.value
      setSaving(true)
      await document.persist()
      const saved = await window.electronAPI.saveManagedSkill({ path: `/skill/${current.name}/SKILL.md`, content: current.content, description: current.description }, 'create', root)
      if (saved.path !== `/skill/${current.name}/SKILL.md` || saved.content !== current.content) throw new Error('Skill 已创建，但读回内容与提交内容不符；创建草稿仍保留。')
      document.rebase({ value: emptyCreation(), version: '' }, true)
      await document.persist()
      await onSaved(current.name)
    } catch (error) { showError('创建 Skill 失败', error) } finally { setSaving(false) }
  }
  return <>
    <header className="flex items-center justify-between"><h1 className="text-xl font-semibold">创建自定义 Skill</h1><div className="flex gap-2"><Button disabled={saving} onClick={onCancel}>取消</Button><Button disabled={saving || !document?.loaded} onClick={() => void create()}>创建</Button></div></header>
    <label className="block text-xs font-medium aw-text-muted">Skill name<Input className={`${input} mt-2`} disabled={saving || !document?.loaded} value={value.name} onChange={event => document?.change({ ...value, name: event.target.value })} /></label>
    <SkillDescriptionField value={value.description} onChange={description => document?.change({ ...value, description })} disabled={saving || !document?.loaded} />
    <section className="space-y-3">
      <div className="flex items-center gap-2"><span className="break-all font-mono text-xs">{value.name ? `/skill/${value.name}/SKILL.md` : 'SKILL.md'}</span><SaveStatus saving={saving || !!document?.saving} dirty={document?.status === 'dirty'} error={!!(document?.error || document?.recoveryError)} loading={!document?.loaded} /></div>
      <div className="skill-markdown-editor"><MarkdownEditor editorLabel="新 Skill 定义" rootPath={root} filePath={null} sessionId="skill:create" preferences={preferences} readOnly={saving || !document?.loaded} content={value.content} editRevision={document?.editRevision} onComposingChange={composing => document?.setComposing(composing)} onChange={content => document?.change({ ...document.value, content })} /></div>
    </section>
  </>
}

type SkillDraft = { content: string; description?: string }
const documentValue = (document: SkillDocument): SkillDraft => ({ content: document.content, description: document.description })

function useSkillDocument(root: string, initial: SkillDocument | null, isDefinition: boolean, onSaved: () => Promise<void>) {
  return useRecoverableSave(root, initial?.path ?? '', initial ? { value: documentValue(initial), version: initial.digest } : null, async (value, version) => {
    const saved = await window.electronAPI.saveManagedSkill({ path: initial!.path, content: value.content, description: isDefinition ? value.description : undefined, expectedDigest: version }, 'update', root)
    if (saved.path !== initial!.path) throw new Error('Skill 保存响应地址不匹配')
    void onSaved()
    return { value: documentValue(saved), version: saved.digest }
  }, 900, false, value => !!value && typeof (value as SkillDraft).content === 'string')
}

function SkillSaveFeedback({ root, initial, document, onSaved }: { root: string; initial: SkillDocument; document: ReturnType<typeof useSkillDocument>; onSaved: () => Promise<void> }) {
  const [confirmReload, setConfirmReload] = useState(false)
  return <>
    {(document?.error || document?.conflict || document?.recoveryError) && <div className="flex flex-wrap gap-2"><Button onClick={() => void document.flush().catch(() => {})}>重试保存</Button><Button onClick={() => setConfirmReload(true)}>重新加载磁盘</Button></div>}
    <ConfirmDialog visible={confirmReload} title="重新加载磁盘" message="放弃当前文件的未保存输入并读取磁盘版本？" onConfirm={() => { void window.electronAPI.readSkillDocument(initial.path, root).then(async saved => { document?.rebase({ value: documentValue(saved), version: saved.digest }, true); await onSaved() }).catch(error => showError('重新读取 Skill 文件失败', error)); setConfirmReload(false) }} onCancel={() => setConfirmReload(false)} />
  </>
}

export type SkillTarget = { path: string; command?: EditorCommand }

function SkillFileEditor({ root, path, document, isDefinition, command }: {
  command?: EditorCommand
  root: string; path: string; document: NonNullable<ReturnType<typeof useSkillDocument>>; isDefinition: boolean
}) {
  const { preferences } = useWritingPreferences(root)
  return <section className="space-y-3">
    {isDefinition && <SkillDescriptionField value={document.value.description ?? ''}
      onChange={description => document.change({ ...document.value, description })} disabled={!document.loaded} />}
    <div className="skill-markdown-editor"><MarkdownEditor editorLabel="Skill 文件原文" rootPath={root} filePath={path} command={command}
      preferences={preferences} readOnly={!document.loaded} content={document.value.content} editRevision={document.editRevision}
      onComposingChange={composing => document.setComposing(composing)} onChange={content => document.change({ ...document.value, content })} /></div>
  </section>
}

function SkillFileReading({ path, content, isDefinition }: { path: string; content: string; isDefinition: boolean }) {
  const markdown = /\.(?:md|markdown)$/i.test(path)
  return <article className="skill-reading" aria-label={isDefinition ? 'Skill 正文' : '资料正文'}>
    {!content.trim() && <p className="text-sm aw-text-muted">文件为空</p>}
    {content.trim() && (markdown ? <MarkdownContent content={content} source={path} /> : <pre className="skill-plain-text">{content}</pre>)}
  </article>
}

function SkillDetail({ root, skill, snapshot, onSaved, onDeleted, target }: {
  target?: SkillTarget
  root: string; skill: ManagedSkillDetail; snapshot: ProjectResourceSnapshot<SkillManagerPayload>
  onSaved: () => Promise<void>; onDeleted: () => Promise<void>
}) {
  const [selection, setSelection] = useState(target?.path ?? skill.path)
  const [editTarget, setEditTarget] = useState<SkillTarget | null>(null)
  useEffect(() => {
    if (!target) return
    setEditTarget(target.command ? target : null)
    setSelection(target.path)
  }, [target])
  const [loadedFile, setLoadedFile] = useState<SkillDocument | null>(null)
  const [loadFailure, setLoadFailure] = useState<string | null>(null)
  const [readAttempt, setReadAttempt] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [referenceName, setReferenceName] = useState('')
  const [busy, setBusy] = useState(false)
  const [removal, setRemoval] = useState<{ path: string; digest: string } | null>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const referenceInput = useRef<HTMLInputElement>(null)
  const addForm = useId()
  const skillDirectory = `/skill/${skill.name}`
  const fileOptions = [
    { value: skill.path, label: 'SKILL.md' },
    ...skill.references.filter(item => item.kind === 'file' && item.path !== skill.path)
      .map(item => ({ value: item.path, label: item.path.slice(skillDirectory.length + 1) })),
  ]
  const selected = fileOptions.some(file => file.value === selection) ? selection : skill.path
  const initial = loadedFile?.path === selected ? loadedFile : null
  const loadError = loadFailure === selected
  const isDefinition = selected === skill.path
  const editing = editTarget?.path === selected
  const document = useSkillDocument(root, initial, isDefinition, onSaved)
  const description = (isDefinition ? document?.value.description : undefined) ?? skill.description
  const content = document?.value.content ?? initial?.content ?? ''

  useEffect(() => {
    let active = true
    setLoadFailure(null)
    void window.electronAPI.readSkillDocument(selected, root).then(value => {
      if (!active) return
      setLoadedFile(value)
      if (value.error) showError('Skill 定义无效，可编辑原文修复', value.error)
    }, error => {
      if (active) {
        setLoadFailure(selected)
        showError('读取 Skill 文件失败', error)
      }
    })
    return () => { active = false }
  }, [root, selected, snapshot, readAttempt])

  const selectFile = (path: string) => {
    if (path === selected) return
    void settleEditorInputs().then(() => {
      setEditTarget(null)
      setSelection(path)
    }).catch(error => showError('请先完成输入法候选，再切换文件', error))
  }
  const toggleEditing = async () => {
    if (!document) return
    if (!editing) { setEditTarget({ path: selected }); return }
    try {
      await settleEditorInputs()
      if (document.dirty || document.saving) await document.flush()
      setEditTarget(null)
    } catch (error) { if (!document.error && !document.conflict && !document.recoveryError) showError('暂时无法结束编辑', error) }
  }
  const closeAdd = () => { if (!busy) setAdding(false) }
  const addReference = async () => {
    const filename = referenceName.trim()
    if (busy || !filename) return
    if (!filename.endsWith('.md') || filename === '.md' || /[/\\]/.test(filename)) {
      showError('请输入以 .md 结尾的文件名')
      return
    }
    setBusy(true)
    try {
      await settleEditorInputs()
      const path = `${skillDirectory}/references/${filename}`
      const saved = await window.electronAPI.saveManagedSkill({ path, content: '' }, 'create', root)
      setEditTarget(null)
      setSelection(saved.path)
      setAdding(false)
      await onSaved()
    } catch (error) {
      const duplicate = error instanceof Error && error.message.endsWith('目标已声明')
      showError(duplicate ? '同名资料已存在' : '添加资料失败', error)
    }
    finally { setBusy(false) }
  }
  const requestRemove = async (path: string) => {
    setBusy(true)
    try {
      await flushEditorSaves()
      const digest = await window.electronAPI.skillStructureVersion(path, root)
      setRemoval({ path, digest })
    } catch (error) { showError('准备删除 Skill 或资料失败', error) }
    finally { setBusy(false) }
  }
  const remove = async () => {
    if (!removal) return
    setBusy(true)
    setRemoval(null)
    try {
      await window.electronAPI.deleteManagedSkill(removal.path, root, removal.digest)
      if (removal.path === skillDirectory) await onDeleted()
      else {
        setEditTarget(null)
        setSelection(skill.path)
        await onSaved()
      }
    } catch (error) { showError('删除 Skill 或资料失败', error) }
    finally { setBusy(false) }
  }
  const removingSkill = removal?.path === skillDirectory
  return <>
    <header className="skill-detail-heading">
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-semibold">{skill.name}</h1>
        {description && <p className="skill-description-content aw-text-muted">{description}</p>}
      </div>
      <div className="relative shrink-0">
        <IconButton ref={menuTrigger} label="Skill 管理操作" aria-haspopup="menu" aria-expanded={menuOpen}
          disabled={busy} onClick={() => setMenuOpen(open => !open)}><Ellipsis size={18} aria-hidden="true" /></IconButton>
        {menuOpen && <MenuSurface label="Skill 管理操作" triggerRef={menuTrigger} className="skill-actions" onClose={() => setMenuOpen(false)}>
          <Button onClick={() => { setReferenceName(''); setAdding(true) }}><Plus size={15} aria-hidden="true" />添加资料</Button>
          <Button onClick={() => void requestRemove(skillDirectory)}><Trash2 size={15} aria-hidden="true" />删除 Skill…</Button>
        </MenuSurface>}
      </div>
    </header>
    <div className="skill-file-bar">
      <div className="skill-file-picker">
        {fileOptions.length === 1
          ? <span className="skill-file-name aw-text-muted"><FileText size={15} aria-hidden="true" />SKILL.md</span>
          : <DropdownSelect compact label="Skill 文件" value={selected} options={fileOptions} disabled={busy} onChange={selectFile} />}
      </div>
      <div className="skill-file-actions">
        {editing && document && <SaveStatus saving={document.saving} dirty={document.dirty}
          error={!!(document.error || document.conflict || document.recoveryError)} loading={!document.loaded} />}
        {!isDefinition && <IconButton label="删除此资料" disabled={busy} onClick={() => void requestRemove(selected)}><Trash2 size={15} aria-hidden="true" /></IconButton>}
        <Button variant="secondary" disabled={busy || !document?.loaded} onClick={() => void toggleEditing()}>
          {!editing && <Pencil size={14} aria-hidden="true" />}{editing ? '完成编辑' : '编辑'}
        </Button>
      </div>
    </div>
    {loadError && <Button onClick={() => setReadAttempt(attempt => attempt + 1)}>重试读取</Button>}
    {initial && <SkillSaveFeedback key={selected} root={root} initial={initial} document={document} onSaved={onSaved} />}
    {initial && editing && document && (!editTarget.command || document.loaded) && (
      <SkillFileEditor command={editTarget.command} key={selected} root={root} path={selected} document={document} isDefinition={isDefinition} />
    )}
    {initial && !editing && <SkillFileReading path={selected} content={content} isDefinition={isDefinition} />}
    {!initial && !loadError && <div role="status" className="text-sm aw-text-muted">正在读取文件…</div>}
    <Dialog open={adding} title="添加资料" initialFocusRef={referenceInput} onClose={closeAdd}
      footer={<><Button disabled={busy} onClick={closeAdd}>取消</Button><Button variant="primary" type="submit" form={addForm}
        disabled={busy || !referenceName.trim()}>添加</Button></>}>
      <form id={addForm} onSubmit={event => { event.preventDefault(); void addReference() }}>
        <label className="block text-sm">资料文件名
          <Input ref={referenceInput} aria-label="资料文件名" className="mt-2 w-full" placeholder="knowledge.md"
            disabled={busy} value={referenceName} onChange={event => { setReferenceName(event.target.value) }} />
        </label>
      </form>
    </Dialog>
    <ConfirmDialog visible={!!removal} title={removingSkill ? '删除 Skill' : '删除资料'}
      message={removingSkill ? `删除“${skill.name}”及其全部资料？` : `删除“${removal?.path.slice(skillDirectory.length + 1) ?? ''}”？`}
      onConfirm={() => void remove()} onCancel={() => setRemoval(null)} />
  </>
}

export const SkillWorkspace: React.FC<{
  target?: SkillTarget
  rootPath: string | null; payload: ProjectResourceSnapshot<SkillManagerPayload> | null; skill: ManagedSkillDetail | null; creating: boolean
  onCancelCreate: () => void; onSaved: (name: string) => Promise<void>; onAutoSaved: () => Promise<void>; onDeleted: () => Promise<void>
}> = ({ rootPath, payload, skill, creating, target, onCancelCreate, onSaved, onAutoSaved, onDeleted }) => {
  if (!rootPath || payload?.projectRef !== rootPath || payload.resourceId !== 'skills') return <div role="status" className="p-4">正在读取 Skill…</div>
  const current = payload.skills.find(item => item.name === skill?.name)
  if (!current && !creating) return <div className="flex h-full items-center justify-center gap-2 aw-text-muted"><BookOpen />选择一个 Skill</div>
  return <div className="aw-skill-workspace h-full overflow-y-auto"><div className="skill-workspace-content mx-auto space-y-5 px-8 py-7">
    {creating && <SkillCreation key={rootPath} root={rootPath} onCancel={onCancelCreate} onSaved={onSaved} />}
    {!creating && current && <SkillDetail key={JSON.stringify([rootPath, current.name])} root={rootPath} skill={current}
      target={target} snapshot={payload} onSaved={onAutoSaved} onDeleted={onDeleted} />}
  </div></div>
}
