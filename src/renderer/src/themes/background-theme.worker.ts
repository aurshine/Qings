import { selectBackgroundTheme } from './selectBackgroundTheme'

const SAMPLE_EDGE = 64

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  try {
    const bitmap = await createImageBitmap(data)
    try {
      const scale = Math.min(1, SAMPLE_EDGE / Math.max(bitmap.width, bitmap.height))
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const context = new OffscreenCanvas(width, height).getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.drawImage(bitmap, 0, 0, width, height)
      self.postMessage(selectBackgroundTheme(context.getImageData(0, 0, width, height).data))
    } finally {
      bitmap.close()
    }
  } catch {
    self.postMessage(null)
  }
}
