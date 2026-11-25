import { characterCount } from '../../../shared/character-count'

export interface SavedValue<T> { value: T; version: string }
export type Writer<T> = (value: T, version: string, session: DocumentSession<T>) => Promise<SavedValue<T>>
interface DraftPersistence<T = unknown> {
  read: () => Promise<string | null>
  write: (raw: string | null, key: string) => Promise<void>
  encode?: (value: T, baseline: SavedValue<T>, editRevision: number) => string
  decode?: (raw: string) => { value: T; baseline: SavedValue<T>; editRevision?: number }
}
type DocumentStatus = 'loading' | 'clean' | 'dirty' | 'saving' | 'conflict' | 'error'
export class DocumentConflict extends Error {}
const equal = (left: unknown, right: unknown) => typeof left === 'string' ? left === right : JSON.stringify(left) === JSON.stringify(right)
const countBody = (value: unknown) => typeof value === 'string' ? characterCount(value) : 0
// A session owns the working value and save task even when its recovery address changes.
export class DocumentSession<T> {
  private countedValue: T | undefined
  private countedCharacters = 0
  get contentCount(): number {
    if (this.countedValue !== this.value) {
      this.countedValue = this.value
      this.countedCharacters = countBody(this.value)
    }
    return this.countedCharacters
  }
  value: T
  baseline: SavedValue<T>
  editRevision = 0
  baselineCount = 0
  error = ''
  conflict: string | null = null
  recoveryError = ''
  saving = false
  loaded = false
  paused = false
  private composing = false
  private deferredIncoming: SavedValue<T> | null = null
  private listeners = new Set<() => void>()
  private persistence: Promise<void> | null = null
  private persistedRevision = -1
  private snapshotRevision = 0
  private pending: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null
  private ready: Promise<void>
  private ended = false
  private obsoleteDraftKeys = new Set<string>()

  constructor(readonly root: string, private draftKey: string, initial: SavedValue<T>, public write: Writer<T>, validate: (value: unknown) => boolean = value => typeof value === typeof initial.value, private drafts: DraftPersistence<T> = {
    read: () => window.electronAPI.readEditorDraft(root, draftKey),
    write: (raw, key) => window.electronAPI.saveEditorDraft(root, key, raw),
  }, private delay = 800, readonly recoveryOnly = false) {
    this.value = initial.value
    this.baseline = initial
    this.countBaseline()
    this.ready = this.drafts.read().then(raw => {
      if (raw) {
        const recovered = this.drafts.decode ? this.drafts.decode(raw) : JSON.parse(raw)
        if (!recovered.baseline || typeof recovered.baseline.version !== 'string' || !validate(recovered.value) || !validate(recovered.baseline.value)) throw new Error('恢复草稿格式无效')
        if (recovered.editRevision !== undefined && (!Number.isSafeInteger(recovered.editRevision) || recovered.editRevision < 0)) throw new Error('恢复编辑版本无效')
        this.value = recovered.value
        this.baseline = equal(recovered.value, initial.value) ? initial : recovered.baseline
        this.editRevision = recovered.editRevision ?? 0
        if (!recoveryOnly && this.dirty && this.baseline.version !== initial.version) this.conflict = '已恢复草稿，磁盘内容也有变化，请处理冲突或另存为。'
        this.countBaseline()
      }
      this.loaded = true
      if (raw) this.persistedRevision = this.snapshotRevision
      this.notify()
    }).catch(error => { this.error = String(error); this.notify(); throw error })
    void this.ready.catch(() => {})
  }

  get key() { return this.draftKey }
  relocateDraft(key: string) {
    if (key === this.draftKey) return
    this.obsoleteDraftKeys.add(this.draftKey)
    this.obsoleteDraftKeys.delete(key)
    this.draftKey = key
    this.snapshotRevision++
  }

  get dirty() { return !equal(this.value, this.baseline.value) }
  get observed() { return this.listeners.size > 0 }
  get status(): DocumentStatus { return !this.loaded ? (this.error ? 'error' : 'loading') : this.recoveryError ? 'error' : this.conflict ? 'conflict' : this.error ? 'error' : this.saving ? 'saving' : this.dirty && (!this.recoveryOnly || this.persistedRevision !== this.snapshotRevision) ? 'dirty' : 'clean' }
  whenReady() { return this.ready }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private countBaseline() { this.baselineCount = countBody(this.baseline.value) }
  private notify() {
    for (const listener of this.listeners) listener()
  }
  configure(delay: number, paused: boolean) {
    if (this.delay === delay && this.paused === paused) return
    this.delay = delay
    this.paused = paused
    this.schedule()
  }
  setComposing(composing: boolean) {
    this.composing = composing
    if (!composing && this.deferredIncoming) {
      const incoming = this.deferredIncoming
      this.deferredIncoming = null
      this.reconcile(incoming)
    }
    this.schedule()
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if ((this.paused || this.composing) && this.recoveryTimer) { clearTimeout(this.recoveryTimer); this.recoveryTimer = null }
    if (this.ended || !this.loaded || this.paused || this.composing || !this.dirty) return
    this.timer = setTimeout(() => {
      this.timer = null
      void (this.conflict ? this.persist() : this.flush()).catch(() => {})
    }, this.delay)
    if (!this.recoveryTimer && this.persistedRevision !== this.snapshotRevision) {
      this.recoveryTimer = setTimeout(() => {
        this.recoveryTimer = null
        void this.persist().catch(() => {})
      }, 2000)
    }
  }
  persist(): Promise<void> {
    if (this.persistence) return this.persistence
    this.persistence = (async () => {
      await Promise.resolve()
      try {
        await this.ready
        while (this.persistedRevision !== this.snapshotRevision) {
          const revision = this.snapshotRevision
          const key = this.key
          const raw = this.dirty ? this.drafts.encode?.(this.value, this.baseline, this.editRevision) ?? JSON.stringify({ value: this.value, baseline: this.baseline, editRevision: this.editRevision }) : null
          await this.drafts.write(raw, key)
          // Keep the previous recovery copy until the new address has been written.
          for (const obsolete of this.obsoleteDraftKeys) {
            if (key !== this.key) break
            await this.drafts.write(null, obsolete)
            this.obsoleteDraftKeys.delete(obsolete)
          }
          this.persistedRevision = revision
        }
        this.recoveryError = ''
      } catch (error) { this.recoveryError = `恢复草稿保存失败：${String(error)}`; throw error }
      finally { this.persistence = null; this.notify() }
    })()
    return this.persistence
  }
  change(value: T) {
    if (!this.loaded || this.ended || equal(value, this.value)) return
    this.value = value
    this.editRevision++
    this.snapshotRevision++
    this.error = ''
    this.schedule()
    this.notify()
  }
  rejectEdit() { this.editRevision++; this.notify() }
  reconcile(incoming: SavedValue<T>) {
    if (this.composing) { this.deferredIncoming = incoming; return }
    if (!this.loaded || this.saving) return
    if (incoming.version === this.baseline.version) return
    if (this.dirty) { this.markConflict('文稿已被外部修改。请处理冲突或另存为。'); return }
    this.rebase(incoming, true)
  }
  markConflict(message: string) { this.conflict = message; this.schedule(); this.notify() }
  rebase(incoming: SavedValue<T>, discard = false) {
    this.baseline = incoming
    this.countBaseline()
    if (discard) { this.value = incoming.value; this.editRevision++ }
    this.snapshotRevision++
    this.error = ''; this.conflict = null
    this.schedule()
    this.notify()
  }
  flush(): Promise<void> {
    if (this.composing) return Promise.reject(new Error('请先完成输入法候选，再保存或切换文档'))
    if (this.pending) return this.pending
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.pending = (async () => {
      await this.ready
      if (this.ended) return
      this.saving = true; this.error = ''; this.notify()
      try {
        await this.persist()
        if (this.conflict) throw new DocumentConflict(this.conflict)
        if (this.recoveryOnly) return
        while (this.dirty && !this.paused && !this.composing) {
          const revision = this.editRevision
          const result = await this.write(this.value, this.baseline.version, this)
          this.baseline = result
          this.countBaseline()
          if (this.editRevision === revision) this.value = result.value
          this.snapshotRevision++
          await this.persist()
          this.notify()
        }
      } catch (error) {
        if (error instanceof DocumentConflict) this.conflict = error.message
        else this.error = error instanceof Error ? error.message : String(error)
        throw error
      } finally { this.saving = false; this.pending = null; this.notify() }
    })()
    return this.pending
  }
  // Save-as ends the source only after the destination has been read and verified.
  async finish() {
    if (this.pending) await this.pending.catch(() => {})
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer)
    this.recoveryTimer = null
    if (this.persistence) await this.persistence
    await this.drafts.write(null, this.key)
    for (const key of this.obsoleteDraftKeys) {
      await this.drafts.write(null, key)
      this.obsoleteDraftKeys.delete(key)
    }
    this.ended = true
    this.baseline = { value: this.value, version: this.baseline.version }
    this.countBaseline(); this.conflict = null; this.error = ''; this.notify()
  }
  /** Stop future autosave timers after the owning project has reached a durable state. */
  suspend() {
    if (this.timer) clearTimeout(this.timer)
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer)
    this.timer = null; this.recoveryTimer = null; this.paused = true
  }
}
