export interface ChatSearchHit {
  sessionId: string
  messageId: string
  role: 'user' | 'assistant'
  excerpt: string
}

// Capture the literal match so the list can highlight it with the original casing.
export function chatSearchPattern(query: string) {
  return new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'iu')
}
