import fs from 'fs'
import { resolveProjectPath } from './project-path-guard'
import { decodeImageDataUrl, readImageAsset } from './image-asset'
import { writeBinaryFileAtomic } from '../desktop/atomic-write'
import { withProjectCommitQueue } from './project-commit'

const BACKGROUND_FILE = '.Qings/background/bg.png'

export function readProjectBackground(root: string): string | null {
  const file = resolveProjectPath(root, BACKGROUND_FILE, { mustExist: false, allowMissingParents: true, expect: 'file' })
  if (!fs.existsSync(file)) return null
  const { data, mimeType } = readImageAsset(root, BACKGROUND_FILE)
  return `data:${mimeType};base64,${data.toString('base64')}`
}

export async function writeProjectBackground(root: string, data: string) {
  const buffer = decodeImageDataUrl(data)
  return withProjectCommitQueue(root, async () => {
    const file = resolveProjectPath(root, BACKGROUND_FILE, { mustExist: false, allowMissingParents: true, expect: 'file' })
    await writeBinaryFileAtomic(file, buffer)
    return { success: true }
  })
}

export async function clearProjectBackground(root: string) {
  return withProjectCommitQueue(root, () => {
    const file = resolveProjectPath(root, BACKGROUND_FILE, { mustExist: false, allowMissingParents: true, expect: 'file' })
    fs.rmSync(file, { force: true })
    return { success: true }
  })
}
