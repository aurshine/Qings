import { Type } from 'typebox'
import { StringEnum } from '../../shared/pi-schema'
import { MAX_TURN_IMAGES } from '../../shared/image-limits'

export const chatImageAttachmentSchema = Type.Object({
  id: Type.String({ minLength: 1 }), assetId: Type.String({ pattern: '^[a-zA-Z0-9_-]+$' }), name: Type.String({ minLength: 1 }), originalName: Type.String({ minLength: 1 }),
  mimeType: StringEnum(['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const),
  dataUrl: Type.String({ minLength: 1 }), size: Type.Integer({ minimum: 0 }),
}, { additionalProperties: false })

export const chatInputMetadataSchema = Type.Object({
  sourceText: Type.Optional(Type.String()), resolvedContext: Type.Optional(Type.String()),
  images: Type.Optional(Type.Array(Type.Omit(chatImageAttachmentSchema, ['dataUrl']), { maxItems: MAX_TURN_IMAGES })),
}, { additionalProperties: false })
