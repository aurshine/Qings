import { lstat, mkdir, open, readdir, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { VfsError, type MountHooks, type ResourceKind } from './contracts'

export const DIRECTORY_FILE = '.directory.md'

export function nameKey(name: string): string {
  return name.normalize('NFC').toUpperCase().normalize('NFC')
}

export function validName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && name === name.trim() && name === name.normalize('NFC')
    && !/[/\\:\x00-\x1f<>|"*?]/.test(name) && !/[. ]$/.test(name)
    && !/^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:\.|$)/i.test(name)
    && !['.GIT', '.QINGS', '.DIRECTORY.MD', 'NODE_MODULES', 'OUT', 'DIST'].includes(nameKey(name))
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

type Mounted = { directory: string; hooks: MountHooks }
type Node = { children: Map<string, Node>; mounted?: Mounted }
export class Mounts {
  private readonly tree: Node = { children: new Map() }

  constructor(private readonly root: string) {}

  mount(path: string, directory: string): MountHooks {
    const location = resolve(this.root, directory)
    inside(this.root, location)
    let node = this.tree
    for (const part of segments(path)) {
      let child = node.children.get(part)
      if (!child) {
        child = { children: new Map() }
        node.children.set(part, child)
      }
      node = child
    }
    const hooks: MountHooks = {}
    node.mounted = { directory: location, hooks }
    return hooks
  }

  locate(path: string, kind: ResourceKind) {
    const parts = segments(path)
    let node = this.tree
    let active = node.mounted
    let depth = 0
    const hooks = active ? [active.hooks] : []
    for (const [index, part] of parts.entries()) {
      const child = node.children.get(part)
      if (!child) break
      node = child
      if (!node.mounted) continue
      active = node.mounted
      depth = index + 1
      hooks.push(active.hooks)
    }
    if (!active) throw new VfsError('INVALID_PATH', '虚拟地址未挂载', path)
    const filename = join(active.directory, ...parts.slice(depth), ...(kind === 'directory' ? [DIRECTORY_FILE] : []))
    return { filename, hooks }
  }

  addressForSelectedFile(scope: string, filename: string): string | null {
    if (outside(relative(this.root, filename))) return null
    const directory = dirname(this.locate(scope, 'directory').filename)
    const suffix = inside(directory, filename).split(sep).join('/')
    const address = childPath(scope, suffix)
    if (this.locate(address, 'file').filename !== filename) {
      throw new VfsError('INVALID_PATH', '选择的文件与挂载位置不一致', address)
    }
    return address
  }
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

async function checkedPath(root: string, filename: string, path: string, create: boolean) {
  const parts = inside(root, filename).split(sep)
  let directory = await realpath(root)
  if (!(await lstat(root)).isDirectory()) throw new VfsError('INVALID_PATH', '项目根目录不安全', path)
  for (const [index, name] of parts.entries()) {
    const candidate = join(directory, name)
    const file = index === parts.length - 1
    let stat = await lstat(candidate).catch(error => {
      if (missing(error)) return null
      throw error
    })
    if (!stat) {
      if ((await readdir(directory)).some(entry => nameKey(entry) === nameKey(name))) {
        throw new VfsError('INVALID_PATH', '实际资源存在大小写或 Unicode 别名', path)
      }
      if (file || !create) return null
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
    if (file) return stat
  }
  return null
}

export async function loadText(root: string, filename: string, path: string, create: false, limit?: number): Promise<string | null>
export async function loadText(root: string, filename: string, path: string, create?: true, limit?: number): Promise<string>
export async function loadText(root: string, filename: string, path: string, create = true, limit = Infinity): Promise<string | null> {
  const existing = await checkedPath(root, filename, path, create)
  if (!existing) {
    if (!create) return null
    const created = await open(filename, 'wx').catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null
      throw error
    })
    await created?.close()
  }
  const before = await checkedPath(root, filename, path, false)
  if (!before) throw new VfsError('IO_ERROR', '资源在打开前消失', path)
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
