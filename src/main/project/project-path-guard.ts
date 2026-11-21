import fs from 'fs'
import path from 'path'
import { isPathInside } from '../desktop/path-containment'

export class ProjectPathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectPathError'
  }
}

function requireProjectRoot(rootPath: string | null): string {
  if (!rootPath) throw new ProjectPathError('当前没有打开的项目目录')
  try {
    const resolved = fs.realpathSync(rootPath)
    if (!fs.statSync(resolved).isDirectory()) throw new ProjectPathError('当前项目路径不是目录')
    return resolved
  } catch (error) {
    if (error instanceof ProjectPathError) throw error
    throw new ProjectPathError(`当前项目目录不可用：${error instanceof Error ? error.message : String(error)}`)
  }
}

export function resolveProjectPath(
  rootPath: string | null,
  inputPath: string,
  options: { mustExist?: boolean; expect?: 'file' | 'directory'; allowRoot?: boolean; allowMissingParents?: boolean } = {},
): string {
  if (typeof inputPath !== 'string' || !inputPath.trim() || inputPath.includes('\0')) {
    throw new ProjectPathError('文件路径无效')
  }
  const root = requireProjectRoot(rootPath)
  const candidate = path.resolve(root, inputPath)
  if (!isPathInside(root, candidate)) throw new ProjectPathError('文件路径不能离开当前项目目录')
  if (!options.allowRoot && path.relative(root, candidate) === '') {
    throw new ProjectPathError('不能对项目根目录执行此操作')
  }

  // Check every ancestor, including dangling links, before any filesystem side effect.
  let ancestor = root
  for (const segment of path.relative(root, candidate).split(path.sep).filter(Boolean)) {
    ancestor = path.join(ancestor, segment)
    try {
      if (fs.lstatSync(ancestor).isSymbolicLink()) throw new ProjectPathError('不允许操作符号链接')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') break
      throw error
    }
  }
  if (fs.existsSync(candidate)) {
    const stats = fs.lstatSync(candidate)
    if (stats.isSymbolicLink()) throw new ProjectPathError('不允许操作符号链接')
    const real = fs.realpathSync(candidate)
    if (!isPathInside(root, real)) throw new ProjectPathError('解析后的文件路径位于项目目录之外')
    if (options.expect === 'file' && !stats.isFile()) throw new ProjectPathError('目标不是文件')
    if (options.expect === 'directory' && !stats.isDirectory()) throw new ProjectPathError('目标不是目录')
    return real
  }

  if (options.mustExist !== false) throw new ProjectPathError('目标路径不存在')
  const parent = path.dirname(candidate)
  let existingParent = parent
  while (options.allowMissingParents && !fs.existsSync(existingParent) && existingParent !== root) {
    existingParent = path.dirname(existingParent)
  }
  if (!fs.existsSync(existingParent)) throw new ProjectPathError('目标父目录不存在')
  const parentStats = fs.lstatSync(existingParent)
  if (parentStats.isSymbolicLink() || !parentStats.isDirectory()) throw new ProjectPathError('目标父目录不安全')
  const realParent = fs.realpathSync(existingParent)
  if (!isPathInside(root, realParent)) throw new ProjectPathError('目标父目录位于项目目录之外')
  return candidate
}
