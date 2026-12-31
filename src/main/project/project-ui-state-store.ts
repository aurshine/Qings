import { isAppThemeId } from '../../shared/app-themes'
import fs from 'fs'
import path from 'path'
import { isDeepStrictEqual } from 'util'
import { writeTextFileAtomicSync } from '../desktop/atomic-write'
import { resolveProjectPath } from './project-path-guard'
import { BACKGROUND_LIMITS, mergeProjectUIState, type PersistedEditorViewState, type ProjectUIState } from '../../shared/project-ui-state'
import { WRITING_LAYOUT_LIMITS } from '../../shared/manuscript'
import { countTitleCharacters, TITLE_MAX_LENGTH } from '../../shared/title-constants'
import { isWritingFont } from '../../shared/writing-fonts'
import { isDocumentAddress, partitionOf } from './project-vfs'

const MAX_BYTES = 2 * 1024 * 1024

interface StoredProjectUIState extends ProjectUIState {
  projectName?: string
}

function projectNameError(value: string): string | null {
  const name = value.trim()
  if (!name) return '项目名不能为空'
  if (countTitleCharacters(name) > TITLE_MAX_LENGTH) return `项目名不能超过 ${TITLE_MAX_LENGTH} 个字符`
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) return '项目名不能包含控制字符或换行符'
  return null
}

const validProjectName = (value: unknown): value is string =>
  typeof value === 'string' && projectNameError(value) === null
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const numberIn = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const text = (value: unknown) => typeof value === 'string'
function fields(value: unknown, validators: Record<string, (value: unknown) => boolean>): boolean {
  return isRecord(value) && Object.entries(value).every(([key, field]) => Object.hasOwn(validators, key) && validators[key](field))
}
function validEditorViewState(value: unknown): value is PersistedEditorViewState {
  return fields(value, {
    state: state => isRecord(state) && JSON.stringify(state).length <= 256 * 1024,
    updatedAt: time => numberIn(time, 0, Number.MAX_SAFE_INTEGER),
  }) && isRecord(value) && Object.hasOwn(value, 'state') && Object.hasOwn(value, 'updatedAt')
}
function validState(value: unknown): value is StoredProjectUIState {
  return fields(value, {
    projectName: validProjectName,
    appearance: value => fields(value, {
      themeId: isAppThemeId,
      bgOpacity: value => numberIn(value, ...BACKGROUND_LIMITS.bgOpacity),
      glassTransparency: value => numberIn(value, ...BACKGROUND_LIMITS.glassTransparency),
      glassBlur: value => numberIn(value, ...BACKGROUND_LIMITS.glassBlur),
      followBackground: value => typeof value === 'boolean',
      bgZoom: value => numberIn(value, ...BACKGROUND_LIMITS.bgZoom),
      bgX: value => numberIn(value, ...BACKGROUND_LIMITS.position),
      bgY: value => numberIn(value, ...BACKGROUND_LIMITS.position),
      bgMode: value => ['cover', 'contain', 'tile'].includes(value as string),
    }),
    writingPreferences: value => fields(value, {
      fontSize: value => numberIn(value, 14, 30) && Number.isInteger(value),
      lineHeight: value => numberIn(value, 1.4, 2.4),
      letterSpacing: value => numberIn(value, WRITING_LAYOUT_LIMITS.letterSpacing.min, WRITING_LAYOUT_LIMITS.letterSpacing.max),
      documentWidth: value => numberIn(value, WRITING_LAYOUT_LIMITS.documentWidth.min, WRITING_LAYOUT_LIMITS.documentWidth.max) && Number.isInteger(value),
      font: isWritingFont,
      showLineNumbers: value => typeof value === 'boolean',
      canvasAlignment: value => value === 'left' || value === 'center',
      typewriterScroll: value => typeof value === 'boolean',
    }),
    editorViewStates: value => isRecord(value) && Object.keys(value).length <= 100
      && Object.entries(value).every(([address, entry]) => isDocumentAddress(address) && validEditorViewState(entry)),
    lastBackstageFile: value => value === '' || (isDocumentAddress(value) && partitionOf(value) === 'backstage'),
    lastMemoryFile: value => value === '' || (isDocumentAddress(value) && partitionOf(value) === 'memory'),
    lastActiveFile: value => value === '' || (isDocumentAddress(value) && partitionOf(value) === 'fiction'),
    chatModel: value => fields(value, { model: text, provider: text }),
  })
}
function statePath(root: string): string {
  return resolveProjectPath(root, 'ui-state.json', { mustExist: false, allowMissingParents: true, expect: 'file' })
}
function readStoredState(root: string): StoredProjectUIState {
  const file = statePath(root)
  if (!fs.existsSync(file)) return {}
  if (fs.statSync(file).size > MAX_BYTES) throw new Error('项目界面状态文件过大')
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file)))
  if (!validState(value)) throw new Error('项目界面状态格式无效')
  return value
}

function writeStoredState(root: string, current: StoredProjectUIState, next: StoredProjectUIState): void {
  const content = `${JSON.stringify(next)}\n`
  if (Buffer.byteLength(content, 'utf8') > MAX_BYTES) throw new Error('项目界面状态文件过大')
  if (!isDeepStrictEqual(current, next)) writeTextFileAtomicSync(statePath(root), content)
}

function uiSnapshot({ projectName: _projectName, ...state }: StoredProjectUIState): ProjectUIState {
  return state
}

export function readProjectUIState(root: string): ProjectUIState {
  return uiSnapshot(readStoredState(root))
}

export function getProjectName(root: string): string {
  try {
    const name = readStoredState(root).projectName
    if (name !== undefined) return name.trim()
  } catch (error) {
    console.warn('[project UI state] falling back to directory name:', error instanceof Error ? error.message : String(error))
  }
  return path.basename(path.resolve(root))
}

export function setProjectName(root: string, input: string): string {
  if (typeof input !== 'string') throw new Error('项目名必须是文本')
  const error = projectNameError(input)
  if (error) throw new Error(error)
  const projectName = input.trim()
  const current = readStoredState(root)
  writeStoredState(root, current, { ...current, projectName })
  return projectName
}

/** Synchronous read/validate/merge/replace cannot interleave with another IPC patch. */
export function patchProjectUIState(root: string, patch: ProjectUIState): ProjectUIState {
  if (!validState(patch) || Object.hasOwn(patch, 'projectName')) throw new Error('项目界面状态字段或值无效')
  if (Object.hasOwn(patch, 'editorViewStates')) throw new Error('编辑器视图必须按文档地址单项更新，整表更新无效')
  const current = readStoredState(root)
  const next = mergeProjectUIState(current, patch)
  writeStoredState(root, current, next)
  return uiSnapshot(next)
}

/** Persist one view without sending or replacing the whole dictionary. */
export function patchProjectEditorViewState(root: string, address: string, viewState: PersistedEditorViewState | null): ProjectUIState {
  if (!isDocumentAddress(address) || (viewState !== null && !validEditorViewState(viewState))) throw new Error('编辑器视图的文档地址或状态值无效')
  const current = readStoredState(root)
  const editorViewStates = { ...current.editorViewStates }
  if (viewState === null) delete editorViewStates[address]
  else editorViewStates[address] = viewState
  const retained = Object.fromEntries(Object.entries(editorViewStates)
    .sort(([, left], [, right]) => right.updatedAt - left.updatedAt)
    .slice(0, 100))
  const next = { ...current, editorViewStates: retained }
  writeStoredState(root, current, next)
  return uiSnapshot(next)
}
