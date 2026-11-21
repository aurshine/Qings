import { redactDiagnostic } from '../../shared/diagnostic-text'

export enum AIErrorType {
  AUTH = 'auth',
  RATE_LIMIT = 'rate_limit',
  NETWORK = 'network',
  SERVER = 'server',
  TIMEOUT = 'timeout',
  INVALID_REQUEST = 'invalid_request',
  UNKNOWN = 'unknown',
}

export class AIError extends Error {
  type: AIErrorType
  statusCode?: number

  constructor(type: AIErrorType, message: string, statusCode?: number) {
    super(message)
    this.name = 'AIError'
    this.type = type
    this.statusCode = statusCode
  }
}

/** Common UI error contract for chat requests and connection tests. */
export function serializeAIError(error: unknown) {
  const classified = error instanceof AIError ? error : classifyError(error)
  return {
    type: classified.type,
    message: redactDiagnostic(formatErrorChain(collectErrorChain(error))),
    statusCode: classified.statusCode,
  }
}

export function classifyError(err: unknown): AIError {
  const errorChain = collectErrorChain(err)
  const statusCode = errorChain
    .map(extractStatusCode)
    .find((status): status is number => status !== undefined)

  if (statusCode === 401 || statusCode === 403) {
    return new AIError(AIErrorType.AUTH, formatMessage(err, 'Authentication failed'), statusCode)
  }

  if (statusCode === 429) {
    return new AIError(AIErrorType.RATE_LIMIT, formatMessage(err, 'Rate limited'), statusCode)
  }

  if (statusCode === 400 || statusCode === 422) {
    return new AIError(AIErrorType.INVALID_REQUEST, formatMessage(err, 'Invalid request'), statusCode)
  }

  if (statusCode !== undefined && statusCode >= 500) {
    return new AIError(AIErrorType.SERVER, formatMessage(err, 'Server error'), statusCode)
  }

  const nodeError = errorChain.find(isNodeError)
  if (nodeError) {
    const code = nodeError.code ?? ''
    if (code === 'ETIMEDOUT' || code === 'ABORT_ERR') {
      return new AIError(AIErrorType.TIMEOUT, formatErrorChain(errorChain))
    }
    if (['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN'].includes(code)) {
      return new AIError(AIErrorType.NETWORK, formatErrorChain(errorChain))
    }
  }

  const message = formatErrorChain(errorChain)
  const errorNames = errorChain
    .filter((item): item is Error => item instanceof Error)
    .map(item => item.name.toLowerCase())
    .join(' ')
  if (/timed?\s*out|timeout|abort/i.test(message) || /timeout|abort/.test(errorNames)) {
    return new AIError(AIErrorType.TIMEOUT, message)
  }

  return new AIError(AIErrorType.UNKNOWN, message)
}

function collectErrorChain(err: unknown): unknown[] {
  const chain: unknown[] = []
  const seen = new Set<unknown>()
  let current: unknown = err

  while (current !== undefined && current !== null && !seen.has(current)) {
    chain.push(current)
    seen.add(current)
    current = typeof current === 'object' && 'cause' in current
      ? (current as { cause?: unknown }).cause
      : undefined
  }

  return chain
}

function formatErrorChain(chain: unknown[]): string {
  const messages = chain
    .map(item => item instanceof Error ? item.message : String(item))
    .filter((message, index, all) => message && all.indexOf(message) === index)
  return messages.join(' — ')
}

function extractStatusCode(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    return (err as Record<string, unknown>).status as number | undefined
  }
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    return (err as Record<string, unknown>).statusCode as number | undefined
  }
  // Pi emits serializable error messages rather than retaining provider SDK Error instances.
  if (err instanceof Error) {
    const prefix = /^(?:[A-Za-z][A-Za-z -]* error \()?([45]\d{2})(?:\)?[:\s])/.exec(err.message)
    if (prefix) return Number(prefix[1])
    if (err.message.startsWith('{')) {
      try {
        const body = JSON.parse(err.message)
        const code = body?.error?.code ?? body?.code
        if (typeof code === 'number' && code >= 400 && code <= 599) return code
      } catch { /* Non-JSON provider diagnostics retain the normal classification fallback. */ }
    }
  }
  return undefined
}

function isNodeError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && 'code' in err
}

function formatMessage(err: unknown, prefix: string): string {
  const detail = err instanceof Error ? err.message : String(err)
  return `${prefix}: ${detail}`
}
