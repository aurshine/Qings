import { Type } from 'typebox'
import { StringEnum } from '../../shared/pi-schema'
import { MAX_TURN_IMAGES } from '../../shared/image-limits'
import type { ChatInputMetadata } from '../../shared/ai-contracts'

export interface InputMetadata extends ChatInputMetadata { requestId: string; steeringId?: string }

const assetId = Type.String({ pattern: '^[a-zA-Z0-9_-]+$', maxLength: 255 })

export const chatImageAttachmentSchema = Type.Object({
  id: Type.String({ minLength: 1 }), assetId, name: Type.String({ minLength: 1 }), originalName: Type.String({ minLength: 1 }),
  mimeType: StringEnum(['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const),
  dataUrl: Type.String({ minLength: 1 }), size: Type.Integer({ minimum: 0 }),
}, { additionalProperties: false })

export const chatInputMetadataSchema = Type.Object({
  sourceText: Type.Optional(Type.String()), resolvedContext: Type.Optional(Type.String()),
  images: Type.Optional(Type.Array(Type.Omit(chatImageAttachmentSchema, ['dataUrl']), { maxItems: MAX_TURN_IMAGES })),
  bodyParts: Type.Optional(Type.Array(Type.Union([
    Type.Object({ type: Type.Literal('text'), text: Type.String() }, { additionalProperties: false }),
    Type.Object({ type: Type.Literal('image_reference'), assetId }, { additionalProperties: false }),
  ]))),
  attachedImageIds: Type.Optional(Type.Array(assetId, { maxItems: MAX_TURN_IMAGES, uniqueItems: true })),
}, { additionalProperties: false })
