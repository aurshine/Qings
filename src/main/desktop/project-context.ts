import { randomUUID } from 'crypto'
import fs from 'fs'
import { app, type WebContents } from 'electron'
import { configureLogProjectProvider, logError, logInfo } from './debug-log'
import { saveLastProjectPath } from './last-project-store'
import { mountProjectResources, releaseProjectResources } from '../project/project-lifecycle'
import { cancelBackgroundMemory, hasRunningChats, releaseProjectConversations } from '../llm/conversation'
import type { ProjectRef, ResourceChange, ProjectResourceChange, ProjectResourceSnapshot } from '../../shared/project-ref'

interface ProjectMount {
  ref: ProjectRef
  root: string
  revision: number
  release?: Promise<void>
}

let current: ProjectMount | null = null
const mounts = new Map<ProjectRef, ProjectMount>()

export function getCurrentProjectPath(): string | null { return current?.root ?? null }
configureLogProjectProvider(getCurrentProjectPath)

function mountedProject(ref: ProjectRef): ProjectMount {
  const mount = mounts.get(ref)
  if (!mount) throw new Error('项目尚未打开或身份无效')
  return mount
}

export function requireOpenedProjectPath(ref: ProjectRef): string {
  const mount = mountedProject(ref)
  if (mount.release) throw new Error('项目正在释放，请重新打开项目')
  return mount.root
}

export async function setCurrentProjectPath(rootPath: string): Promise<ProjectRef | null> {
  if (!rootPath) {
    current = null
    return null
  }
  const root = rootPath.startsWith('project_') ? mountedProject(rootPath).root : fs.realpathSync(rootPath)
  if (!fs.statSync(root).isDirectory()) throw new Error('项目路径不是目录')
  const findMount = () => Array.from(mounts.values()).find(mount => mount.root === root)
  await findMount()?.release?.catch(() => {})
  const durationsMs = await mountProjectResources(root)
  if (current?.root === root) return current.ref
  saveLastProjectPath(app.getPath('userData'), root)
  current = findMount() ?? { ref: `project_${randomUUID()}`, root, revision: 0 }
  mounts.set(current.ref, current)
  logInfo('project.open.timings', { durationsMs })
  return current.ref
}

/** Revoke an inactive mount only after its writes and project-scoped caches have settled. */
export async function releaseOpenedProject(ref: ProjectRef): Promise<void> {
  const mount = mounts.get(ref)
  if (!mount) return
  if (current === mount) throw new Error('不能释放当前项目')
  if (mount.release) return mount.release
  const { root } = mount
  if (hasRunningChats(root)) throw new Error('请先停止此项目的生成任务')
  mount.release = cancelBackgroundMemory(root).then(() => releaseProjectResources(root, () => {
    if (current === mount) throw new Error('项目已重新激活，取消释放')
  })).then(() => {
    releaseProjectConversations(root)
    mounts.delete(ref)
  })
  try { await mount.release } finally { mount.release = undefined }
}

export function projectRevision(projectRef: ProjectRef): number {
  return mountedProject(projectRef).revision
}

export function projectSnapshot<T>(projectRef: ProjectRef, resourceId: string, value: T, revision?: number): ProjectResourceSnapshot<T> {
  const mount = mountedProject(projectRef)
  return Object.assign({}, value, { projectRef, resourceId, revision: revision ?? mount.revision })
}

/** A notification failure must not turn a committed write into an apparent failure. */
export function publishProjectResourceChanged(sender: Pick<WebContents, 'send' | 'isDestroyed'>, projectRef: ProjectRef,
  change: ResourceChange, origin: 'author' | 'agent' = 'author'): void {
  const mount = mountedProject(projectRef)
  if (origin === 'author' && (change.resourceId === '/memory' || change.resourceId.startsWith('/memory/'))) {
    void cancelBackgroundMemory(mount.root, true)
  }
  const payload: ProjectResourceChange = { ...change, projectRef, revision: ++mount.revision }
  try { if (!sender.isDestroyed()) sender.send('ai:resource-changed', payload) }
  catch (error) { logError('project.notification', error, { projectRef, resourceId: change.resourceId }) }
}
