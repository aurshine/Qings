import { setTimeout as delay } from 'node:timers/promises'
import { retryDelayMs } from '@earendil-works/pi-ai'
import { modelRetryPolicy } from './model-retry'
import { logError } from '../../desktop/debug-log'
import { readAISettings } from '../../project/ai-settings-store'
import { auxiliaryList, type AuxiliaryTask } from '../../../shared/ai-settings'
import type { ProjectModelRef } from '../../../shared/model-catalog'
import { AIError, AIErrorType, classifyError } from '../ai-error'
import { resolveClientConfig, type ProjectModel } from './model-resolver'

const AUXILIARY_RETRIES = 1

type ModelOptions = Pick<Parameters<typeof resolveClientConfig>[1], 'timeout' | 'max_tokens'>

/** One route per task. Pass one model request to run so a retry cannot replay tool or storage operations. */
export function createAuxiliaryModelRouter(root: string | null, task: AuxiliaryTask, fallback: ProjectModelRef, options: ModelOptions = {}, boundFallback?: ProjectModel) {
  const settings = root ? readAISettings(root) : undefined
  const selected = settings?.selectedModels ?? {}
  const candidates = auxiliaryList(settings ?? {}, task).filter(({ provider, model }) => Object.hasOwn(selected, provider) && selected[provider].includes(model))
  const route = [...candidates, fallback]
  let index = 0
  let current: ProjectModel | undefined

  const resolve = async (signal?: AbortSignal): Promise<ProjectModel> => {
    while (index < route.length) {
      signal?.throwIfAborted()
      if (current) return current
      const ref = route[index]
      try {
        const isFallback = index === candidates.length
        const effort = isFallback ? (task === 'title' ? 'auto' : undefined) : candidates[index].effort ?? 'auto'
        current = isFallback && boundFallback ? boundFallback
          : await resolveClientConfig(root, { provider: ref.provider, model: ref.model, ...options }, effort)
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
    const policy = modelRetryPolicy()
    const auxiliaryTimeout = options.timeout === undefined ? undefined : Math.max(1,
      Math.floor((options.timeout - candidates.length * policy.baseDelayMs) / (candidates.length * (AUXILIARY_RETRIES + 1) + 1)))
    for (;;) {
      const model = await resolve(signal)
      const isFallback = index === candidates.length
      // Titles keep their hard deadline and one final attempt. Delegation can recover on the parent model.
      const retries = isFallback ? (boundFallback ? policy.maxRetries : 0) : AUXILIARY_RETRIES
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
          const reason = deadline?.aborted ? deadline.reason : error
          const retry = attempt < retries && isRetryable(reason)
          if (isFallback && !retry) throw reason
          logError('agent.auxiliary-model.request', reason, { ...route[index], attempt: attempt + 1 })
          if (!retry) break
          await delay(retryDelayMs(policy, attempt + 1), undefined, { signal })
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
  if (/insufficient_quota|quota exceeded|out of budget|billing|usage_limit_exceeded|usage limit reached|(?:Go|Free)UsageLimitError/i.test(String(error))) return false
  return statusCode === 408 || type === AIErrorType.NETWORK || type === AIErrorType.RATE_LIMIT || type === AIErrorType.SERVER
    || type === AIErrorType.TIMEOUT || (type === AIErrorType.UNKNOWN && /fetch failed|connection (?:closed|reset|error)|network error/i.test(String(error)))
}
