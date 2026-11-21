import fs from 'fs'
import path from 'path'
import { writeTextFileAtomicSync } from './atomic-write'

const FILE_NAME = 'last-project.json'
const MAX_FILE_BYTES = 16 * 1024

export function readLastProjectPath(userDataPath: string): string | null {
  const filePath = path.join(userDataPath, FILE_NAME)
  try {
    if (fs.statSync(filePath).size > MAX_FILE_BYTES) return null
    const value: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (!value || typeof value !== 'object' || !('path' in value)) return null
    const projectPath = value.path
    return typeof projectPath === 'string' && path.isAbsolute(projectPath) ? projectPath : null
  } catch {
    return null
  }
}

export function saveLastProjectPath(userDataPath: string, projectPath: string): void {
  if (!path.isAbsolute(projectPath)) throw new Error('项目路径必须是绝对路径')
  writeTextFileAtomicSync(path.join(userDataPath, FILE_NAME), `${JSON.stringify({ path: projectPath })}\n`)
}
