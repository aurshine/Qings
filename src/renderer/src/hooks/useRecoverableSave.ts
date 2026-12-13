import { useEffect, useMemo, useState } from 'react'
import { showError } from '../utils/toastManager'

import { DocumentSession, type SavedValue, type Writer } from './document-session'
import { settleEditorInputs } from './editor-input'
const activeSaves = new Set<DocumentSession<unknown>>()
const documents = new Map<string, DocumentSession<unknown>>()
const discardedDrafts = new Map<string, { root: string; cleanup: Promise<void> }>()
export function acquireDocumentSession<T>(root: string, key: string, create: () => DocumentSession<T>): DocumentSession<T> {
  const identity = JSON.stringify([root, key])
  const existing = documents.get(identity) as DocumentSession<T> | undefined
  if (existing) return existing
  const session = create()
  documents.set(identity, session as DocumentSession<unknown>)
  return session
}

export function relocateDocumentSession<T>(document: DocumentSession<T>, key: string) {
  if (document.key === key) return
  const previous = JSON.stringify([document.root, document.key])
  if (documents.get(previous) === document) documents.delete(previous)
  document.relocateDraft(key)
  documents.set(JSON.stringify([document.root, key]), document as DocumentSession<unknown>)
}

export function observeDocument<T>(document: DocumentSession<T>, redraw: () => void) {
  let previous = ''
  const update = () => {
    const problem = document.recoveryError || document.conflict || document.error
    if (problem && problem !== previous) {
      const message = !document.loaded ? '读取恢复草稿失败' : document.recoveryError ? '保存恢复草稿失败'
        : document.conflict ? '磁盘内容已更改，请处理冲突' : '保存失败，修改已保留为恢复草稿'
      showError(message, problem)
    }
    previous = problem
    redraw()
  }
  const unsubscribe = document.subscribe(update)
  update()
  return unsubscribe
}

export function registerEditorSave<T>(document: DocumentSession<T>) {
  documents.set(JSON.stringify([document.root, document.key]), document as DocumentSession<unknown>)
  activeSaves.add(document as DocumentSession<unknown>)
  return () => {
    if (document.status === 'clean' && !document.saving) {
      activeSaves.delete(document as DocumentSession<unknown>)
      documents.delete(JSON.stringify([document.root, document.key]))
    }
  }
}

export function discardEditorSave<T>(document: DocumentSession<T>) {
  const identity = JSON.stringify([document.root, document.key])
  document.suspend()
  activeSaves.delete(document as DocumentSession<unknown>)
  if (documents.get(identity) === document) documents.delete(identity)
  // An in-flight save may still be writing the draft. Clear it after that save settles.
  const cleanup = document.finish()
    .catch(error => console.error('无法清理已删除文档的恢复草稿', error))
    .finally(() => discardedDrafts.delete(identity))
  discardedDrafts.set(identity, { root: document.root, cleanup })
}

export function editorDiscardPending(root: string, key: string) {
  return discardedDrafts.get(JSON.stringify([root, key]))?.cleanup
}

export async function persistProjectEditorDrafts(root: string): Promise<void> {
  await settleEditorInputs()
  await Promise.all([...activeSaves].filter(document => document.root === root).map(document => document.persist()))
}

export async function flushEditorSaves(): Promise<void> {
  await settleEditorInputs()
  const saves = [...activeSaves].map(async document => {
    try { await document.flush() } catch (error) {
      if (!document.loaded) throw error
      await document.persist()
    }
    if (!document.observed && document.status === 'clean') {
      activeSaves.delete(document)
      documents.delete(JSON.stringify([document.root, document.key]))
    }
  })
  await Promise.all([...saves, ...[...discardedDrafts.values()].map(entry => entry.cleanup)])
}

/** Persist and forget every unobserved session for one inactive project. */
export async function releaseProjectDocuments(root: string, stillInactive = () => true): Promise<void> {
  await settleEditorInputs()
  await Promise.all([...discardedDrafts.values()].filter(entry => entry.root === root).map(entry => entry.cleanup))
  const owned = [...documents.entries()].filter(([, document]) => document.root === root)
  for (const [, document] of owned) {
    await document.whenReady()
    if (!stillInactive()) return
    if (document.observed) throw new Error('项目文档仍在编辑，暂不能释放')
    try { await document.flush() }
    catch { await document.persist() }
    if (!stillInactive()) return
  }
  // Commit teardown only after every session is durable. A failure or reactivation
  // must not leave some still-owned sessions with their autosave suspended.
  if (!stillInactive()) return
  for (const [, document] of owned) {
    document.suspend()
    activeSaves.delete(document)
    const identity = JSON.stringify([document.root, document.key])
    if (documents.get(identity) === document) documents.delete(identity)
  }
}

export function attachRecoverableEditor<T>(document: DocumentSession<T>, redraw: () => void) {
  const unsubscribe = observeDocument(document, redraw)
  activeSaves.add(document as DocumentSession<unknown>)
  return async () => {
    unsubscribe()
    // A StrictMode cleanup and reattach happen in the same effect cycle.
    await Promise.resolve()
    if (document.observed) return
    try { await document.flush() }
    catch (error) {
      try { await document.persist(); showError('保存失败，修改已保留为恢复草稿', error) }
      catch (recoveryError) { showError(document.loaded ? '保存恢复草稿失败' : '读取恢复草稿失败', recoveryError) }
    } finally {
      if (!document.observed && !document.dirty) {
        activeSaves.delete(document as DocumentSession<unknown>)
        const identity = JSON.stringify([document.root, document.key])
        if (documents.get(identity) === document) documents.delete(identity)
      }
    }
  }
}

export function useRecoverableSave<T>(root: string | null, key: string, initial: SavedValue<T> | null, write: Writer<T>, delay: number, paused = false, validate?: (value: unknown) => boolean, recoveryOnly = false) {
  const [, redraw] = useState(0)
  const document = useMemo(() => {
    if (!root || !initial) return null
    return acquireDocumentSession(root, key, () => new DocumentSession(root, key, initial, write, validate, undefined, delay, recoveryOnly))
  }, [root, key, initial !== null])
  if (document) document.write = write
  useEffect(() => {
    if (!document) return
    const detach = attachRecoverableEditor(document, () => redraw(value => value + 1))
    return () => { void detach() }
  }, [document])
  const incoming = useMemo(() => JSON.stringify(initial), [initial])
  useEffect(() => { if (initial && document) document.reconcile(initial) }, [document, incoming])
  useEffect(() => { document?.configure(delay, paused) }, [document, delay, paused])
  return document
}
