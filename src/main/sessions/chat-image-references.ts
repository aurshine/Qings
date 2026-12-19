import type { SessionEntry } from '@earendil-works/pi-coding-agent'
import type { UserMessage } from '@earendil-works/pi-ai'
import { nameNewChatImages, renderChatBody } from '../../shared/chat-image-references'
import type { ChatInputMetadata } from '../../shared/ai-contracts'

export function indexChatImages(entries: SessionEntry[]) {
  const images = new Map<string, string>()
  for (const entry of entries) {
    if (entry.type !== 'custom' || entry.customType !== 'qings.input') continue
    for (const image of (entry.data as ChatInputMetadata | undefined)?.images ?? []) {
      if (!images.has(image.assetId)) images.set(image.assetId, image.name)
    }
  }
  return images
}

// A copied path may skip numbers that belonged to other versions.
export function nextImageNumber(images: Map<string, string>) {
  let next = 1
  for (const name of images.values()) next = Math.max(next, Number(name.slice(2)) + 1)
  return next
}

export function prepareChatImageReferences(message: UserMessage, assetIds: string[], metadata: ChatInputMetadata,
  known: Map<string, string>, visible: Map<string, string>): { message: UserMessage; imageLabels: string[] } {
  const attachments = metadata.images ?? []
  const parts = metadata.bodyParts ?? []
  const attached = metadata.attachedImageIds ?? []
  const references = parts.flatMap(part => part.type === 'image_reference' ? [part.assetId] : [])
  const expected = [...new Set([...references, ...attached])]
  const images = typeof message.content === 'string' ? [] : message.content.filter(block => block.type === 'image')
  if (expected.length !== assetIds.length || assetIds.length !== attachments.length || images.length !== assetIds.length || expected.some((id, index) =>
    assetIds[index] !== id || attachments[index].assetId !== id || attachments[index].mimeType !== images[index].mimeType)) {
    throw new Error('图片附件与正文引用不匹配')
  }

  const attachedIds = new Set(attached)
  const newNames = nameNewChatImages(attached.filter(id => !known.has(id)), nextImageNumber(known))
  for (const image of attachments) {
    if (!visible.has(image.assetId) && (known.has(image.assetId) || !attachedIds.has(image.assetId))) throw new Error('引用的图片不在当前会话分支')
  }
  const nameFor = (assetId: string) => (known.get(assetId) ?? newNames.get(assetId))!
  // Persist new assets in numbering order. Transport order still follows the body references.
  const byId = new Map(attachments.map(image => [image.assetId, image]))
  metadata.images = [...new Set([...attached, ...assetIds])].map(id => ({ ...byId.get(id)!, name: nameFor(id) }))
  metadata.sourceText = renderChatBody(parts, nameFor)
  const text = metadata.resolvedContext ? `${metadata.sourceText}\n\n${metadata.resolvedContext}` : metadata.sourceText
  return { message: { ...message, content: [{ type: 'text', text }, ...images] }, imageLabels: assetIds.map(nameFor) }
}
