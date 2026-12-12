import { setTimeout as delay } from 'node:timers/promises'

const BASE_DELAY_MS = 1000

// Pi doubles a fixed base. Sample once per independent session or auxiliary request.
export function modelRetryPolicy() {
  return { enabled: true, maxRetries: 3, baseDelayMs: Math.round(BASE_DELAY_MS * (0.75 + Math.random() * 0.5)),
    maxAgentDelayMs: 30_000, provider: { maxRetries: 0 } }
}

// SDK error conversion can discard response headers. Observe them before decoding.
const cooldowns = new Map<string, number>()
const MAX_COOLDOWN_WAIT_MS = 30_000

function retryAfterMs(value: string | null) {
  if (!value) return 0
  const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) && ms > 0 ? ms : 0
}

/** Project credentials are configured per provider. Never retain the key itself. */
export function modelFetch(root: string, provider: string, send = globalThis.fetch): typeof fetch {
  const scope = JSON.stringify([root, provider])
  return async (input, init) => {
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const deadline = Date.now() + MAX_COOLDOWN_WAIT_MS
    for (;;) {
      signal?.throwIfAborted()
      const until = cooldowns.get(scope) ?? 0
      const remaining = until - Date.now()
      if (remaining <= 0) break
      if (until > deadline) throw new Error('供应商要求的等待时间超过 30 秒，请稍后再试')
      await delay(remaining + Math.floor(Math.random() * 250), undefined, { signal })
    }
    const response = await send(input, init)
    if (response.status === 429 || response.status === 503) {
      const wait = retryAfterMs(response.headers.get('retry-after')) || (response.status === 429 ? BASE_DELAY_MS : 0)
      const now = Date.now()
      for (const [key, expires] of cooldowns) if (expires <= now) cooldowns.delete(key)
      if (wait) cooldowns.set(scope, Math.max(cooldowns.get(scope) ?? 0, now + wait))
    }
    return response
  }
}
