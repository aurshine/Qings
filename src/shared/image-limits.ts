/** Product limits, checked again by the privileged asset boundary. */
export const IMAGE_MIME_EXTENSIONS = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
} as const
export type AssetImageMime = keyof typeof IMAGE_MIME_EXTENSIONS
export const IMAGE_MIME_TYPES = Object.keys(IMAGE_MIME_EXTENSIONS) as AssetImageMime[]
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_EDGE = 8192
export const MAX_IMAGE_PIXELS = 32 * 1024 * 1024
export const MAX_TURN_IMAGES = 6
export const MAX_TURN_IMAGE_BYTES = 20 * 1024 * 1024
