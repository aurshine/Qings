export type ResourceKind = 'file' | 'directory'
export type AttributeValue = string | number | boolean | null | AttributeValue[] | { [key: string]: AttributeValue }
export interface Child { name: string; kind: ResourceKind }
export interface Diagnostic { path: string; message: string }
interface Pagination { offset: number; limit: number; total: number; reached_end: boolean }
export interface ReadResult {
  path: string
  kind: ResourceKind
  text: string
  pagination: Pagination | null
  diagnostics: Diagnostic[]
}
export interface MutationResult { path: string; diagnostics: Diagnostic[] }
export interface Snapshot {
  path: string
  kind: ResourceKind
  raw: string
  content: string
  attributes: Readonly<Record<string, AttributeValue>>
  children: readonly Child[]
  diagnostics: Diagnostic[]
}
export interface Change {
  path: string
  kind: ResourceKind
  physicalPath: string
  before: string | null
  after: string
}
type ErrorCode = 'INVALID_PATH' | 'NOT_FOUND' | 'MATCH_NOT_FOUND' | 'MATCH_AMBIGUOUS'
  | 'INVALID_FORMAT' | 'CONFLICT' | 'UNSUPPORTED' | 'CANCELLED' | 'IO_ERROR'

export class VfsError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly path?: string) {
    super(message)
    this.name = 'VfsError'
  }
}

export interface MountHooks {
  prepare_read_hook?: (path: string, raw: string) => void | Promise<void>
  after_read_hook?: (path: string, raw: string) => void | Promise<void>
  prepare_edit_hook?: (path: string, before: string, candidate: string) => void | Promise<void>
  after_edit_hook?: (path: string, before: string, current: string) => void | Promise<void>
}

export interface VfsOptions {
  commit(changes: readonly Change[]): Promise<void>
  checkReady?(): void
  log?(error: unknown, path: string, phase: 'read' | 'mutation' | 'after_read' | 'after_edit'): void
  validateChild?(parent: string, child: Child): void
  excludedName?(name: string): boolean
  readLimit?(path: string, kind: ResourceKind): number
  fixedRoots?: readonly string[]
}
