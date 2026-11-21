/** Credential patterns apply to diagnostics only, never manuscript/report bodies. */
export function redactDiagnostic(value: string): string {
  return value
    .replace(/(Bearer\s+)\S+/gi, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|authorization|password|token|secret)["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi, '$1[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
}

/** Show the diagnostic message, without serializing an Error's stack or other fields. */
export function formatDiagnosticMessage(error: unknown, fallback: string): string {
  const detail = (error instanceof Error ? error.message : typeof error === 'string' ? error : '').trim()
  return detail ? `${fallback}：${redactDiagnostic(detail)}` : fallback
}
