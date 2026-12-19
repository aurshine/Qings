import fs from 'fs'
import path from 'path'
import { SessionManager } from '@earendil-works/pi-coding-agent'
import { resolveProjectPath } from '../project/project-path-guard'

function inspectSessionDirectory(root: string) {
  const directory = resolveProjectPath(root, 'pi/sessions', { mustExist: false, expect: 'directory', allowMissingParents: true })
  // The SDK reads headers during find/list; enforce containment before handing it paths.
  const files = fs.existsSync(directory) ? fs.readdirSync(directory)
    .filter(name => name.endsWith('.jsonl'))
    .map(name => resolveProjectPath(root, path.join(directory, name), { mustExist: true, expect: 'file' })) : []
  return { directory, files }
}

export function piSessionDirectory(root: string): string {
  return inspectSessionDirectory(root).directory
}

export function piSessionFiles(root: string): string[] {
  return inspectSessionDirectory(root).files
}

function findPiSession(root: string, id: string): string | undefined {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('非法会话 ID')
  const file = SessionManager.findById(path.resolve(root), id, piSessionDirectory(root))
  return file ? resolveProjectPath(root, file, { mustExist: true, expect: 'file' }) : undefined
}

export function openPiSession(root: string, id: string): SessionManager {
  const file = findPiSession(root, id)
  const directory = piSessionDirectory(root)
  return file ? SessionManager.open(file, directory, path.resolve(root)) : SessionManager.create(path.resolve(root), directory, { id })
}

export function deletePiSession(root: string, id: string): void {
  const file = findPiSession(root, id)
  if (file) fs.unlinkSync(file)
}
