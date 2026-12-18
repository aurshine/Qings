import { useContext, useEffect, useState } from 'react'
import { LockKeyhole, Pencil, RotateCcw } from 'lucide-react'
import { workspaceAreas } from '../../../../shared/workspace-area'
import { formatDiagnosticMessage } from '../../../../shared/diagnostic-text'
import type { TurnChangeSummary, TurnFileChange } from '../../../../shared/turn-changes'
import { Button } from '../../components/ui/controls'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { ComparisonContext, type ComparisonTurns } from '../../workbench/comparison'
import { TurnDiffEditor, useDraftModel } from './TurnDiffEditor'

type FileEntry = TurnChangeSummary['files'][number]
type Version = { id: string; side: 'before' | 'after'; label: string; value: string }
const current = { value: 'current', label: '当前稿' }

function version(id: string, side: Version['side'], label: string): Version {
  return { id, side, label, value: id + '-' + side }
}

// An omitted side uses the live draft. Only the right pane accepts edits.
export type VersionPair = { left?: Version; right?: Version }
export function useVersionHistory(root: string, turns?: ComparisonTurns) {
  const [history, setHistory] = useState<Map<string, Version[]>>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!turns) return
    let cancelled = false
    async function load(branch: ComparisonTurns) {
      const result = new Map<string, Version[]>()
      for (const turn of branch) {
        const summary = await window.electronAPI.getTurnChangeSummary(turn.id, root)
        if (cancelled) return
        for (const file of summary?.files ?? []) {
          const choices = result.get(file.path) ?? []
          if (file.kind === 'created') choices.length = 0
          else if (!choices.length) choices.push(version(turn.id, 'before', '初始稿'))
          if (file.kind !== 'deleted') choices.push(version(turn.id, 'after', `第 ${turn.number} 轮修改`))
          result.set(file.path, choices)
        }
      }
      setHistory(result)
    }
    void load(turns).catch(reason => { if (!cancelled) setError(formatDiagnosticMessage(reason, '读取历史版本失败')) })
    return () => { cancelled = true }
  }, [root, turns])
  return { history, error }
}

function useSnapshot(root: string, path: string, id: string | undefined, raw: boolean) {
  const [snapshot, setSnapshot] = useState<{ id: string; raw: boolean; file?: TurnFileChange; error?: string }>()
  useEffect(() => {
    if (!id) return
    let cancelled = false
    window.electronAPI.readTurnChangeFile(id, path, root, raw ? undefined : 'content').then(file => {
      if (!cancelled) setSnapshot({ id, raw, file })
    }).catch(reason => {
      if (!cancelled) setSnapshot({ id, raw, error: formatDiagnosticMessage(reason, '读取快照失败') })
    })
    return () => { cancelled = true }
  }, [root, path, id, raw])
  return snapshot && snapshot.id === id && snapshot.raw === raw ? snapshot : undefined
}

interface Props {
  root: string
  id: string
  versions: ReturnType<typeof useVersionHistory>
  file: FileEntry
  themeId: string
  busy: boolean
  onBusy: (busy: boolean) => void
  pair?: VersionPair
  onPair: (pair?: VersionPair) => void
  onRevert: () => void
}

export function FileComparison({ root, id, file, versions, themeId, busy, onBusy, pair, onPair, onRevert }: Props) {
  const workspace = useContext(ComparisonContext)
  const draftModel = useDraftModel()
  const eligible = workspace && file.kind !== 'deleted' && !(file.kind === 'created' && file.reverted)
    && workspaceAreas.some(area => file.displayPath.startsWith('/' + area + '/'))
  const history = eligible ? versions.history?.get(file.path) : undefined
  const index = history?.findIndex(item => item.id === id && item.side === 'after') ?? -1
  const choices = index >= 0 ? history : undefined
  const options = choices ? [current, ...choices.slice().reverse()] : []
  const error = eligible && (versions.error || (versions.history && !choices && '原记录已清理或该路径已重新创建'))
  const [openError, setOpenError] = useState('')
  const [roundOnly, setRoundOnly] = useState(false)
  const previous = choices?.[index - 1]
  const baseline = version(id, 'before', file.kind === 'created' ? '新建前（空）' : '本轮开始时')
  const result = choices?.[index] ?? version(id, 'after', '本轮结束时')
  const left = pair ? pair.left : roundOnly ? baseline : previous ?? baseline
  const right = pair ? pair.right : result
  const draft = !left || !right ? workspace?.draft(file.displayPath) : undefined
  const other = useSnapshot(root, file.path, right?.id, !pair)
  const original = useSnapshot(root, file.path, left?.id === right?.id ? undefined : left?.id, !pair)
  const before = left ? (left.id === right?.id ? other : original)?.file?.[left.side] : draft?.content
  const after = right ? other?.file?.[right.side] : draft?.content
  // Manual edits between turns are part of the version comparison, but never part of a turn reversal.
  const gap = !pair && !roundOnly && previous?.side === 'after' && other?.file && before !== undefined && before !== other.file.before
  const failure = original?.error || other?.error || ((!left || !right) && !draft && '当前稿已关闭或移出项目') ||
    (pair && (before === null || after === null) && '该版本没有正文')
  const reset = () => { onPair(); setRoundOnly(false); setOpenError('') }
  const select = async (side: 'left' | 'right', key: string) => {
    if (!workspace || !choices || busy) return
    setOpenError('')
    const choice = choices.find(item => item.value === key)
    if (!choice && key !== current.value) return
    if (choice === (side === 'left' ? left : right)) return
    const next = { left, right, [side]: choice }
    if (!next.left && !next.right) {
      if (side === 'left') next.right = left
      else next.left = right
    }
    if (next.left === baseline) next.left = result
    if (previous && next.left === previous && next.right === result) return reset()
    if (!choice && !draft) {
      onBusy(true)
      try {
        if (!await workspace.open(file.displayPath)) {
          setOpenError('无法打开当前稿，请检查文件是否存在或有保存冲突。')
          return
        }
      } catch (reason) {
        setOpenError(formatDiagnosticMessage(reason, '打开当前稿失败'))
        return
      } finally { onBusy(false) }
    }
    setRoundOnly(false)
    onPair(next)
  }
  const header = (side: 'left' | 'right', selected?: Version) => {
    const editable = side === 'right' && !selected && draft && !draft.busy && !draft.conflict
    return <div className="turn-diff-version" data-side={side}>
      {eligible ? <>
        <DropdownSelect compact label={side === 'left' ? '左侧参考稿' : '右侧对比稿'} disabled={busy || !choices}
          value={selected?.value ?? current.value} placeholder={selected?.label} options={options}
          onChange={key => void select(side, key)} />
        <span className="turn-diff-access">{editable ? <><Pencil size={13} />可编辑</> : <><LockKeyhole size={13} />只读</>}</span>
      </> : side === 'left' ? '修改前' : '修改后'}
    </div>
  }
  return <>
    <div className="turn-diff-resource">
      <div className="turn-diff-path">{file.displayPath}</div>
      {draft && !right && <Button disabled={draft.busy || draft.conflict} onClick={() => void draft.flush()}>{draft.status}</Button>}
      {(pair || roundOnly) && <Button disabled={busy} onClick={reset}><RotateCcw size={14} />返回默认对比</Button>}
      {!pair && (gap ? <Button variant="secondary" disabled={busy} onClick={() => setRoundOnly(true)}>仅看本轮</Button>
        : <Button variant="secondary" disabled={busy || file.reverted} onClick={onRevert}>撤回改动</Button>)}
    </div>
    {(openError || error) && <p className="turn-diff-error" role="alert">{openError || error}</p>}
    <div className="turn-diff-sides">{header('left', left)}{header('right', right)}</div>
    {failure ? <p className="turn-diff-placeholder" role="alert">{failure}</p>
      : before === undefined || after === undefined ? <p className="turn-diff-placeholder" role="status">正在读取快照…</p>
      : <TurnDiffEditor key={JSON.stringify([left?.value, right?.value, !pair])} before={before ?? ''} after={after ?? ''}
          draft={right ? undefined : draft} draftModel={draftModel} themeId={themeId} />}
  </>
}
