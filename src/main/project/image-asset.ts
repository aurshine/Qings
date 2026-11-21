import fs from 'fs'
import { imageSize } from 'image-size'
import { IMAGE_MIME_EXTENSIONS, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE, MAX_IMAGE_PIXELS, type AssetImageMime } from '../../shared/image-limits'
import { resolveProjectPath } from './project-path-guard'

export function inspectImage(data: Buffer, expectedMime?: AssetImageMime): AssetImageMime {
  if (!data.length || data.length > MAX_IMAGE_BYTES) throw new Error('图片大小必须在 10 MiB 以内')
  // Whitelist raster signatures before invoking the metadata parser (never SVG/XML).
  const type = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png'
    : data[0] === 255 && data[1] === 216 && data[2] === 255 ? 'jpg'
    : /^GIF8[79]a$/.test(data.subarray(0, 6).toString('ascii')) ? 'gif'
    : data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP' ? 'webp' : null
  const mime = Object.entries(IMAGE_MIME_EXTENSIONS).find(([, extension]) => extension === type)?.[0] as AssetImageMime | undefined
  if (!mime || (expectedMime && mime !== expectedMime)) throw new Error('图片格式无效，仅支持 PNG/JPEG/WebP/GIF')
  let size: ReturnType<typeof imageSize>
  try { size = imageSize(data) } catch { throw new Error('图片尺寸头部无效') }
  if (!Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width < 1 || size.height < 1
    || size.width > MAX_IMAGE_EDGE || size.height > MAX_IMAGE_EDGE || size.width * size.height > MAX_IMAGE_PIXELS) {
    throw new Error('图片尺寸超限：边长最多 8192，总像素最多 32 Mi')
  }
  return mime
}

export function decodeImageDataUrl(value: string, expectedMime?: AssetImageMime, expectedBytes?: number): Buffer {
  // Bound the encoded string before regex/capture and Buffer allocation.
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64) throw new Error('图片大小超过 10 MiB')
  if (expectedBytes !== undefined && (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > MAX_IMAGE_BYTES)) throw new Error('图片资产大小无效')
  const header = /^data:(image\/(?:png|jpeg|webp|gif));base64,/.exec(value)
  if (!header || (expectedMime && header[1] !== expectedMime)) throw new Error('图片资产格式无效')
  const payload = value.slice(header[0].length)
  if (!payload.length || payload.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) throw new Error('图片 Base64 格式无效')
  const bytes = payload.length / 4 * 3 - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0)
  if (bytes > MAX_IMAGE_BYTES || (expectedBytes !== undefined && bytes !== expectedBytes)) throw new Error('图片资产大小无效')
  const data = Buffer.from(payload, 'base64')
  inspectImage(data, header[1] as AssetImageMime)
  return data
}

/** Open once, fstat before allocation/read, then read at most that bounded size. */
export function readImageAsset(root: string, address: string): { data: Buffer; mimeType: AssetImageMime } {
  const file = resolveProjectPath(root, address, { mustExist: false, allowMissingParents: true, expect: 'file' })
  const fd = fs.openSync(file, 'r')
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || !stat.size || stat.size > MAX_IMAGE_BYTES) throw new Error('图片大小超过 10 MiB 或文件无效')
    const data = Buffer.allocUnsafe(stat.size)
    let offset = 0
    while (offset < data.length) {
      const read = fs.readSync(fd, data, offset, data.length - offset, offset)
      if (!read) throw new Error('图片读取时已变化')
      offset += read
    }
    if (fs.readSync(fd, Buffer.alloc(1), 0, 1, offset)) throw new Error('图片读取时已变化')
    return { data, mimeType: inspectImage(data) }
  } finally { fs.closeSync(fd) }
}
