import type { UserMessage, ImageContent } from '@earendil-works/pi-ai'
import fs from 'fs'
import path from 'path'
import { writeBinaryFileAtomic } from '../desktop/atomic-write'
import { resolveProjectPath } from '../project/project-path-guard'
import { withProjectCommitQueue } from '../project/project-commit'
import { decodeImageDataUrl, readImageAsset } from '../project/image-asset'
import { IMAGE_MIME_EXTENSIONS as MIME_EXTENSIONS, MAX_TURN_IMAGES, MAX_TURN_IMAGE_BYTES, MAX_IMAGE_BYTES } from '../../shared/image-limits'
import type { ChatTurnInput } from '../../shared/ai-contracts'
import type { ChatImageAttachment } from '../../shared/app-contracts'

const CHAT_ASSET_DIR = path.join('chat', 'assets')
const SAFE_ID = /^[a-zA-Z0-9_-]+$/

function assertSafeId(value: string, label: string): void {
  if (typeof value !== 'string' || value.length > 255 || !SAFE_ID.test(value)) throw new Error(`${label} 无效`)
}

function sessionAssetDir(rootPath: string, sessionId: string): string {
  assertSafeId(sessionId, '会话 ID')
  return resolveProjectPath(rootPath, path.join(CHAT_ASSET_DIR, sessionId), { mustExist: false, allowMissingParents: true, expect: 'directory' })
}

function assetPath(rootPath: string, sessionId: string, assetId: string, mimeType: keyof typeof MIME_EXTENSIONS): string {
  assertSafeId(assetId, '图片资产 ID')
  if (!Object.hasOwn(MIME_EXTENSIONS, mimeType)) throw new Error('图片资产格式无效')
  return resolveProjectPath(rootPath, path.join(sessionAssetDir(rootPath, sessionId), `${assetId}.${MIME_EXTENSIONS[mimeType]}`), { mustExist: false, allowMissingParents: true, expect: 'file' })
}

export async function saveChatImageAssets(rootPath: string, sessionId: string, images: ChatImageAttachment[]): Promise<void> {
  if (!rootPath) throw new Error('缺少项目目录')
  return withProjectCommitQueue(rootPath, async () => {
    if (!Array.isArray(images) || images.length > MAX_TURN_IMAGES
      || images.some(image => !Number.isSafeInteger(image.size) || image.size < 1 || image.size > MAX_IMAGE_BYTES)
      || images.reduce((sum, image) => sum + image.size, 0) > MAX_TURN_IMAGE_BYTES) throw new Error('每轮最多 6 张图片，总大小不超过 20 MiB')
    const prepared = images.map(image => ({ image, data: decodeImageDataUrl(image.dataUrl, image.mimeType, image.size) }))
    for (const { image } of prepared) assetPath(rootPath, sessionId, image.assetId, image.mimeType)
    const directory = sessionAssetDir(rootPath, sessionId)
    await fs.promises.mkdir(directory, { recursive: true })
    for (const { image, data } of prepared) {
      const target = assetPath(rootPath, sessionId, image.assetId, image.mimeType)
      try {
        const existing = readImageAsset(rootPath, target).data
        if (!existing.equals(data)) throw new Error(`图片资产 ${image.assetId} 已存在但内容不同`)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        await writeBinaryFileAtomic(target, data)
      }
    }
  })
}

export function copyChatImageAssets(root: string, source: string, target: string, images: Omit<ChatImageAttachment, 'dataUrl'>[]) {
  if (!images.length) return
  fs.mkdirSync(sessionAssetDir(root, target), { recursive: true })
  for (const { assetId, mimeType } of images) {
    const image = readImageAsset(root, assetPath(root, source, assetId, mimeType))
    if (image.mimeType !== mimeType) throw new Error('图片资产格式不匹配')
    fs.writeFileSync(assetPath(root, target, assetId, mimeType), image.data, { flag: 'wx' })
  }
}

export async function deleteChatImageAssets(rootPath: string, sessionId: string): Promise<void> {
  return withProjectCommitQueue(rootPath, () => {
    const directory = sessionAssetDir(rootPath, sessionId)
    if (fs.existsSync(directory)) fs.rmSync(directory, { recursive: true, force: true })
  })
}

export function loadChatImageAttachment(rootPath: string, sessionId: string, image: Omit<ChatImageAttachment, 'dataUrl'>): ChatImageAttachment {
  const { data, mimeType } = readImageAsset(rootPath, assetPath(rootPath, sessionId, image.assetId, image.mimeType))
  if (mimeType !== image.mimeType) throw new Error('图片资产格式不匹配')
  return { ...image, mimeType, size: data.length, dataUrl: `data:${mimeType};base64,${data.toString('base64')}` }
}

export function resolveTurnInput(rootPath: string, sessionId: string, input: ChatTurnInput): UserMessage {
  if (!input || typeof input !== 'object' || Object.keys(input).some(key => key !== 'content')) throw new Error('对话只接受本轮输入')
  if (typeof input.content === 'string') return { role: 'user', content: input.content, timestamp: Date.now() }
  if (!Array.isArray(input.content) || !input.content.length) throw new Error('用户消息内容不能为空')
  let declaredBytes = 0, declaredCount = 0
  for (const block of input.content) {
    if (block?.type !== 'image_asset') continue
    if (++declaredCount > MAX_TURN_IMAGES) throw new Error('每轮最多 6 张图片')
    const size = fs.statSync(assetPath(rootPath, sessionId, block.assetId, block.mimeType)).size
    if (!size || size > MAX_IMAGE_BYTES || (declaredBytes += size) > MAX_TURN_IMAGE_BYTES) throw new Error('图片大小超限')
  }
  let count = 0, bytes = 0
  const content = input.content.map(block => {
    if (block?.type === 'text' && typeof block.text === 'string' && Object.keys(block).every(key => ['type', 'text'].includes(key))) return { type: 'text' as const, text: block.text }
    if (block?.type !== 'image_asset' || !Object.hasOwn(MIME_EXTENSIONS, block.mimeType) || Object.keys(block).some(key => !['type', 'assetId', 'mimeType'].includes(key))) throw new Error('用户输入仅支持文本与项目图片资产')
    const { data, mimeType } = readImageAsset(rootPath, assetPath(rootPath, sessionId, block.assetId, block.mimeType))
    if (mimeType !== block.mimeType) throw new Error('图片资产格式不匹配')
    bytes += data.length
    if (++count > MAX_TURN_IMAGES || bytes > MAX_TURN_IMAGE_BYTES) throw new Error('每轮最多 6 张图片，总大小不超过 20 MiB')
    return { type: 'image', data: data.toString('base64'), mimeType } satisfies ImageContent
  })
  return { role: 'user', content, timestamp: Date.now() }
}
