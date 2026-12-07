import path from 'path'
import { randomUUID } from 'crypto'
import fs from 'fs'
import { app, type WebContents } from 'electron'
import { configureLogProjectProvider, logError, logInfo } from './debug-log'
import { saveLastProjectPath } from './last-project-store'
import { mountProjectResources, releaseProjectResources } from '../project/project-lifecycle'
import { hasRunningChats, releaseProjectConversations } from '../llm/conversation'
import type { ProjectRef, ResourceChange, ProjectResourceChange, ProjectResourceSnapshot } from '../../shared/project-ref'

let currentRootPath: string | null = null
const mounts = new Map<ProjectRef, string>()
const roots = new Map<string, ProjectRef>()
const revisions = new Map<ProjectRef, number>()
const releases = new Map<string, Promise<void>>()

export function getCurrentProjectPath(): string | null { return currentRootPath }
configureLogProjectProvider(getCurrentProjectPath)

function mountedProjectPath(projectRef: ProjectRef): string {
  const root = mounts.get(projectRef)
  if (!root) throw new Error('项目尚未打开或身份无效')
  return root
}

export function requireOpenedProjectPath(projectRef: ProjectRef): string {
  const root = mountedProjectPath(projectRef)
  if (releases.has(root)) throw new Error('项目正在释放，请重新打开项目')
  return root
}

export async function setCurrentProjectPath(rootPath: string): Promise<ProjectRef | null> {
  if (!rootPath) {
    currentRootPath = null;
    return null
  }
  const nextRootPath = rootPath.startsWith('project_') ? mountedProjectPath(rootPath) : fs.realpathSync(rootPath)
  if (!fs.statSync(nextRootPath).isDirectory()) throw new Error('项目路径不是目录')
  await releases.get(nextRootPath)?.catch(() => {})
  const durationsMs = await mountProjectResources(nextRootPath)
  if (currentRootPath && path.resolve(currentRootPath) === path.resolve(nextRootPath)) return roots.get(nextRootPath)!
  saveLastProjectPath(app.getPath('userData'), nextRootPath)
  currentRootPath = nextRootPath
  const ref = roots.get(nextRootPath) ?? `project_${randomUUID()}`
  roots.set(nextRootPath, ref); mounts.set(ref, nextRootPath)
  if (!revisions.has(ref)) revisions.set(ref, 0)
  logInfo('project.open.timings', { durationsMs })
  return ref
}

/** Revoke an inactive mount only after its writes and project-scoped caches have settled. */
export async function releaseOpenedProject(projectRef: ProjectRef): Promise<void> {
  const root = mounts.get(projectRef)
  if (!root) return
  if (currentRootPath && path.resolve(currentRootPath) === path.resolve(root)) throw new Error('不能释放当前项目')
  const pending = releases.get(root)
  if (pending) return pending
  if (hasRunningChats(root)) throw new Error('请先停止此项目的生成任务')
  const release = (async () => {
    await releaseProjectResources(root, () => {
      if (currentRootPath && path.resolve(currentRootPath) === path.resolve(root)) throw new Error('项目已重新激活，取消释放')
    })
    releaseProjectConversations(root)
    mounts.delete(projectRef); roots.delete(root); revisions.delete(projectRef)
  })()
  releases.set(root, release)
  try { await release } finally { releases.delete(root) }
}

export function projectSnapshot<T>(projectRef: ProjectRef, resourceId: string, value: T, revision = projectRevision(projectRef)): ProjectResourceSnapshot<T> {
  projectRef = projectRefForRoot(projectRef)
  return Object.assign({}, value, { projectRef, resourceId, revision })
}

function projectResourceChanged(projectRef: ProjectRef, change: ResourceChange): ProjectResourceChange {
  projectRef = projectRefForRoot(projectRef)
  const revision = revisions.get(projectRef)! + 1
  revisions.set(projectRef, revision)
  return { ...change, projectRef, revision }
}

export function projectRevision(projectRef: ProjectRef): number {
  projectRef = projectRefForRoot(projectRef)
  return revisions.get(projectRef)!
}

/** A notification failure must not turn a committed write into an apparent failure. */
export function publishProjectResourceChanged(sender: Pick<WebContents, 'send' | 'isDestroyed'>, projectRef: ProjectRef, change: ResourceChange): void {
  const payload = projectResourceChanged(projectRef, change)
  try { if (!sender.isDestroyed()) sender.send('ai:resource-changed', payload) }
  catch (error) { logError('project.notification', error, { projectRef, resourceId: change.resourceId }) }
}

/** Host-only projection; never authorizes an incoming renderer value. */
export function projectRefForRoot(root: string): ProjectRef {
  const ref = roots.get(root) ?? (mounts.has(root) ? root : undefined)
  if (!ref) throw new Error('项目尚未打开或身份无效')
  return ref
}
