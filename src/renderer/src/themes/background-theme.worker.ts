import { selectBackgroundTheme } from './selectBackgroundTheme'

const SAMPLE_EDGE = 64

self.onmessage = async ({ data }: MessageEvent<Blob | string>) => {
  try {
    // Re-matching uses the project's stored data URL. Keep decoding off the UI thread.
    const image = typeof data === 'string'
      ? new Blob([Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), char => char.charCodeAt(0))])
      : data
    const bitmap = await createImageBitmap(image)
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
