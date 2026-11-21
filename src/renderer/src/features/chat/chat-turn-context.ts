import { MAX_TURN_IMAGES } from '../../../../shared/image-limits'
import type { ChatImageAttachment, ChatMessage, SelectedTextContext } from '../../global'
import { countUploadedImages } from './chat-state'
import { createMentionResolver, escapeXml, resolveMentionsToContext } from './mentionResolver'

export async function prepareChatTurnContext(mentions: string[], images: ChatImageAttachment[], referenceMessages: ChatMessage[], selectedTextContext: SelectedTextContext | null, resolvedContextOverride?: string) {
  let mentionContext = ''
  let submittedImages = images
  if (resolvedContextOverride !== undefined) mentionContext = resolvedContextOverride;
  else {
    const allImages = [...referenceMessages.flatMap(message => message.role === 'user' ? message.images ?? [] : []), ...images];
    const resolver = createMentionResolver(selectedTextContext, allImages);
    const resolved = await resolveMentionsToContext(mentions, resolver);
    mentionContext = resolved.context;
    submittedImages = [...images, ...resolved.images.filter(image => !images.some(current => current.assetId === image.assetId))];
    if (submittedImages.length > MAX_TURN_IMAGES) throw new Error(`本轮引用和上传的图片总数不能超过 ${MAX_TURN_IMAGES} 张`);
    const imageReferences = resolved.images.map(image => {
      const number = countUploadedImages(referenceMessages) + submittedImages.findIndex(item => item.assetId === image.assetId) + 1;
      return `<reference type="图片" assetId="${image.assetId}" name="${escapeXml(image.originalName)}" imageTag="image-${number}" />`;
    });
    mentionContext = [mentionContext, ...imageReferences].filter(Boolean).join('\n\n');
  }
  return { mentionContext, submittedImages }
}
