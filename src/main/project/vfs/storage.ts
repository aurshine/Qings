import { lstat, mkdir, open, readdir, realpath, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { VfsError, type Child, type ResourceKind } from './contracts'

export const DIRECTORY_FILE = '.directory.md'
export const VFS_DIRECTORY = 'vfs'
export const PARTITIONS = ['fiction', 'backstage', 'skill', 'memory'] as const

export function nameKey(name: string): string {
  return name.normalize('NFC').toUpperCase().normalize('NFC')
}

export function validName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && name === name.trim() && name === name.normalize('NFC')
    && !/[/\\:\x00-\x1f<>|"*?]/.test(name) && !/[. ]$/.test(name)
    && !/^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:\.|$)/i.test(name)
    && !['.GIT', '.DIRECTORY.MD', 'NODE_MODULES', 'OUT', 'DIST'].includes(nameKey(name))
}

export function segments(path: string): string[] {
  if (path === '/') return []
  if (typeof path !== 'string' || !path.startsWith('/')) throw new VfsError('INVALID_PATH', '需要绝对虚拟路径')
  const parts = path.slice(1).split('/')
  if (!parts.every(validName)) throw new VfsError('INVALID_PATH', '虚拟路径包含非法名称')
  return parts
}

export function isWithinMount(virtualPath: string, mountPath: string): boolean {
  const address = segments(virtualPath)
  return segments(mountPath).every((part, index) => part === address[index])
}

export function childPath(parent: string, name: string): string {
  return parent === '/' ? '/' + name : parent + '/' + name
}

export function parentPath(path: string): string {
  return path.slice(0, path.lastIndexOf('/')) || '/'
}

export function resourceFilename(root: string, path: string, kind: ResourceKind): string {
  const parts = segments(path)
  const [partition] = parts
  if ((parts.length && !PARTITIONS.some(name => name === partition)) || (parts.length < 2 && kind === 'file')) {
    throw new VfsError('INVALID_PATH', '虚拟地址不属于项目资源', path)
  }
  const target = join(root, VFS_DIRECTORY, ...parts)
  return kind === 'directory' ? join(target, DIRECTORY_FILE) : target
}

export function addressForSelectedFile(root: string, scope: string, filename: string): string | null {
  if (outside(relative(root, filename))) return null
  const directory = dirname(resourceFilename(root, scope, 'directory'))
  const selected = relative(directory, filename)
  if (outside(selected)) throw new VfsError('INVALID_PATH', '请选择当前分区内或项目目录外的另存位置')
  const address = childPath(scope, selected.split(sep).join('/'))
  if (resourceFilename(root, address, 'file') !== filename) {
    throw new VfsError('INVALID_PATH', '选择的文件与资源位置不一致', address)
  }
  return address
}

function outside(relativePath: string): boolean {
  return relativePath === '..' || relativePath.startsWith('..' + sep) || isAbsolute(relativePath)
}

function inside(root: string, filename: string): string {
  const result = relative(root, filename)
  if (outside(result)) {
    throw new VfsError('INVALID_PATH', '资源位于项目目录之外')
  }
  return result
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function checkedPath(root: string, filename: string, path: string, create: boolean, kind: ResourceKind = 'file') {
  const parts = inside(root, filename).split(sep)
  let directory = await realpath(root)
  if (!(await lstat(root)).isDirectory()) throw new VfsError('INVALID_PATH', '项目根目录不安全', path)
  for (const [index, name] of parts.entries()) {
    const candidate = join(directory, name)
    const last = index === parts.length - 1
    const file = last && kind === 'file'
    let stat = await lstat(candidate).catch(error => {
      if (missing(error)) return null
      throw error
    })
    if (!stat) {
      if ((await readdir(directory)).some(entry => nameKey(entry) === nameKey(name))) {
        throw new VfsError('INVALID_PATH', '实际资源存在大小写或 Unicode 别名', path)
      }
      if (last || !create) return null
      await mkdir(candidate).catch(error => {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      })
      stat = await lstat(candidate)
    }
    if (stat.isSymbolicLink() || (file ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory())) {
      throw new VfsError('INVALID_PATH', '实际资源类型或链接不安全', path)
    }
    if (await realpath(candidate) !== candidate) {
      throw new VfsError('INVALID_PATH', '实际地址与声明的资源名称不一致', path)
    }
    directory = candidate
    if (last) return stat
  }
  return null
}

export async function loadText(root: string, filename: string, path: string, create: boolean, limit = Infinity): Promise<string | null> {
  const existing = await checkedPath(root, filename, path, create)
  if (!existing) {
    if (!create) return null
    const created = await open(filename, 'wx').catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null
      throw error
    })
    await created?.close()
    if (!await checkedPath(root, filename, path, false)) throw new VfsError('IO_ERROR', '资源在打开前消失', path)
  }
  const handle = await open(filename, constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW))
  try {
    const opened = await handle.stat()
    const current = await checkedPath(root, filename, path, false)
    if (!current || opened.ino !== current.ino || opened.dev !== current.dev || !opened.isFile() || opened.nlink !== 1) {
      throw new VfsError('INVALID_PATH', '资源在打开时发生变化', path)
    }
    if (opened.size > limit) throw new VfsError('INVALID_FORMAT', '实际文件超过资源容量上限', path)
    const bytes = await handle.readFile()
    if (bytes.length > limit) throw new VfsError('INVALID_FORMAT', '实际文件超过资源容量上限', path)
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } finally {
    await handle.close()
  }
}

export async function verifyWritable(root: string, filename: string, path: string): Promise<void> {
  await checkedPath(root, filename, path, false)
}

export async function storedSize(root: string, filename: string, path: string): Promise<number> {
  return (await checkedPath(root, filename, path, false))?.size ?? 0
}

export async function removeUndeclaredResources(root: string, readLimit: (path: string) => number,
  readChildren: (path: string, raw: string) => ReadonlyMap<string, Child>, beforeRemove?: () => void,
): Promise<number> {
  const declarations = new Map<string, string>()
  const targets: Array<{ filename: string; address: string; kind: ResourceKind }> = []

  async function scan(address: string): Promise<void> {
    const descriptor = resourceFilename(root, address, 'directory')
    const directory = dirname(descriptor)
    if (!await checkedPath(root, directory, address, false, 'directory') && address !== '/') return
    const raw = await loadText(root, descriptor, address, false, readLimit(address))
    if (raw === null && address === '/') throw new VfsError('INVALID_FORMAT', '项目根目录声明缺失')
    const entries = await readdir(directory, { withFileTypes: true })
    if (raw === null) {
      if (entries.length) throw new VfsError('INVALID_FORMAT', `目录声明缺失，无法清理 ${address}`, address)
      return
    }
    declarations.set(address, raw)
    const children = readChildren(address, raw)
    const byName = new Map(Array.from(children.values(), child => [nameKey(child.name), child]))
    const seen = new Set<string>()
    for (const entry of entries) {
      const key = nameKey(entry.name)
      if (key === nameKey(DIRECTORY_FILE)) continue
      const child = byName.get(key)
      const next = childPath(address, entry.name)
      if (child) {
        if (child.name !== entry.name || (child.kind === 'directory' ? !entry.isDirectory() : !entry.isFile())) {
          throw new VfsError('INVALID_PATH', `实际资源与声明的名称或类型不一致 ${next}`, next)
        }
        seen.add(child.name)
      } else if (entry.isDirectory() || entry.isFile()) {
        targets.push({ filename: join(directory, entry.name), address: next, kind: entry.isDirectory() ? 'directory' : 'file' })
      }
    }
    for (const child of children.values()) {
      const next = childPath(address, child.name)
      if (child.kind === 'directory') await scan(next)
      // An absent listing entry may still resolve to a filesystem alias.
      else if (!seen.has(child.name)) await verifyWritable(root, resourceFilename(root, next, 'file'), next)
    }
  }

  await scan('/')
  for (const [address, raw] of declarations) {
    if (await loadText(root, resourceFilename(root, address, 'directory'), address, false, readLimit(address)) !== raw) {
      throw new VfsError('CONFLICT', `目录声明已变化，请重新清理 ${address}`, address)
    }
  }
  beforeRemove?.()
  let removed = 0
  for (const { filename, address, kind } of targets) {
    if (!await checkedPath(root, filename, address, false, kind)) continue
    await rm(filename, { recursive: kind === 'directory' })
    removed++
  }
  return removed
}
