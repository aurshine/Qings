export function randomId(prefix: string): string {
  return `${prefix}_${globalThis.crypto.randomUUID()}`
}
