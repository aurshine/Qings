import { MAX_TURN_IMAGES, MAX_TURN_IMAGE_BYTES } from '../../../../shared/image-limits'
import type { ChatBodyPart } from '../../../../shared/app-contracts'
import type { ChatImageAttachment, ChatMessage, SelectedTextContext } from '../../global'
import { createMentionResolver, resolveMentionsToContext } from './mentionResolver'

export async function prepareChatTurnContext(mentions: string[], images: ChatImageAttachment[], referenceMessages: ChatMessage[], selectedTextContext: SelectedTextContext | null, resolvedContextOverride?: string, bodyParts: ChatBodyPart[] = []) {
  const available = new Map(referenceMessages.flatMap(message => message.role === 'user' ? (message.images ?? []).map(image => [image.assetId, image] as const) : []))
  for (const image of images) available.set(image.assetId, image)
  const references = bodyParts.flatMap(part => part.type === 'image_reference' ? [part.assetId] : [])
  const assetIds = [...new Set([...references, ...images.map(image => image.assetId)])]
  if (assetIds.length > MAX_TURN_IMAGES) throw new Error(`本轮引用和上传的图片总数不能超过 ${MAX_TURN_IMAGES} 张`)
  const submittedImages = assetIds.map(id => {
    const image = available.get(id)
    if (!image?.dataUrl) throw new Error(image?.name ? `无法读取${image.name}，请重新选择图片` : '引用的图片已移除，请重新选择或删除引用')
    return image
  })
  if (submittedImages.reduce((bytes, image) => bytes + image.size, 0) > MAX_TURN_IMAGE_BYTES) throw new Error('本轮上传和引用的图片总大小不能超过 20 MiB')
  const mentionContext = resolvedContextOverride ?? (await resolveMentionsToContext(mentions, createMentionResolver(selectedTextContext))).context
  return { mentionContext, submittedImages }
}
