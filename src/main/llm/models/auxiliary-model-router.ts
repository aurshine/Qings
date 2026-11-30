import { setTimeout as delay } from 'node:timers/promises'
import { logError } from '../../desktop/debug-log'
import { readAISettings } from '../../project/ai-settings-store'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { AIError, AIErrorType, classifyError } from '../ai-error'
import { resolveClientConfig, type ProjectModel } from './model-resolver'

const AUXILIARY_RETRIES = 1
const RETRY_DELAY_MS = 100

type ModelOptions = Pick<Parameters<typeof resolveClientConfig>[1], 'timeout' | 'max_tokens'>

/** One route per task. Pass one model request to run so a retry cannot replay tool or storage operations. */
export function createAuxiliaryModelRouter(root: string | null, fallback: ProjectModelRef, options: ModelOptions = {}, boundFallback?: ProjectModel) {
  const settings = root ? readAISettings(root) : undefined
  const selected = settings?.selectedModels ?? {}
  const candidates = (settings?.auxiliaryModels ?? []).filter(({ provider, model }) => Object.hasOwn(selected, provider) && selected[provider].includes(model))
  const route = [...candidates, fallback]
  let index = 0
  let current: ProjectModel | undefined

  const resolve = async (signal?: AbortSignal): Promise<ProjectModel> => {
    while (index < route.length) {
      signal?.throwIfAborted()
      if (current) return current
      const ref = route[index]
      try {
        current = index === candidates.length && boundFallback ? boundFallback : await resolveClientConfig(root, { ...ref, ...options })
        signal?.throwIfAborted()
        return current
      } catch (error) {
        signal?.throwIfAborted()
        if (index === candidates.length) throw error
        logError('agent.auxiliary-model.resolve', error, { ...ref })
        index++
      }
    }
    throw new Error('辅助任务没有可用模型')
  }

  const run = async <T>(request: (model: ProjectModel, signal?: AbortSignal, timeoutMs?: number) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const auxiliaryTimeout = options.timeout === undefined ? undefined : Math.max(1,
      Math.floor((options.timeout - candidates.length * RETRY_DELAY_MS) / (candidates.length * (AUXILIARY_RETRIES + 1) + 1)))
    for (;;) {
      const model = await resolve(signal)
      const isFallback = index === candidates.length
      for (let attempt = 0; ; attempt++) {
        signal?.throwIfAborted()
        const timeoutMs = isFallback ? options.timeout : auxiliaryTimeout
        const deadline = !isFallback && timeoutMs !== undefined ? AbortSignal.timeout(timeoutMs) : undefined
        const requestSignal = deadline && signal ? AbortSignal.any([signal, deadline]) : deadline ?? signal
        try {
          const result = await withAttemptDeadline(() => request(model, requestSignal, timeoutMs), deadline ? requestSignal : undefined)
          requestSignal?.throwIfAborted()
          return result
        } catch (error) {
          signal?.throwIfAborted()
          if (isFallback) throw error
          const reason = deadline?.aborted ? deadline.reason : error
          logError('agent.auxiliary-model.request', reason, { ...route[index], attempt: attempt + 1 })
          if (attempt === AUXILIARY_RETRIES || !isRetryable(reason)) break
          await delay(RETRY_DELAY_MS * 2 ** attempt, undefined, { signal })
        }
      }
      index++
      current = undefined
    }
  }

  return { resolve, run }
}

async function withAttemptDeadline<T>(request: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return request()
  signal.throwIfAborted()
  const { promise, reject } = Promise.withResolvers<never>()
  const abort = () => reject(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  try { return await Promise.race([request(), promise]) }
  finally { signal.removeEventListener('abort', abort) }
}

function isRetryable(error: unknown): boolean {
  const { type, statusCode } = error instanceof AIError ? error : classifyError(error)
  return statusCode === 408 || type === AIErrorType.NETWORK || type === AIErrorType.RATE_LIMIT || type === AIErrorType.SERVER
    || type === AIErrorType.TIMEOUT || (type === AIErrorType.UNKNOWN && /fetch failed|connection (?:closed|reset)|network error/i.test(String(error)))
}
