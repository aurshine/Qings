import { isAppThemeId, type AppThemeId } from '../../../shared/app-themes'

export async function matchBackgroundTheme(image: Blob | string, signal: AbortSignal): Promise<AppThemeId | null> {
  if (signal.aborted) return null
  try {
    const worker = new Worker(new URL('./background-theme.worker.ts', import.meta.url), { type: 'module' })
    try {
      return await new Promise<AppThemeId | null>(resolve => {
        const cancel = () => resolve(null)
        signal.addEventListener('abort', cancel, { once: true })
        const reply = (theme: unknown) => {
          signal.removeEventListener('abort', cancel)
          resolve(isAppThemeId(theme) ? theme : null)
        }
        worker.onmessage = event => reply(event.data)
        worker.onerror = () => reply(null)
        worker.onmessageerror = () => reply(null)
        try { worker.postMessage(image) } catch { reply(null) }
      })
    } finally {
      worker.terminate()
    }
  } catch {
    return null
  }
}
