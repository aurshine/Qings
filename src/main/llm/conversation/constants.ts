/** Fixed request identity prefix shared by conversation runs; not a retry setting. */
export const REQUEST_ID_PREFIX = 'ai-req-'

/** Maximum output tokens for generating a chat title, including model reasoning. */
// The visible title limit is separate; 128 tokens can truncate reasoning before any title.
export const CHAT_TITLE_MAX_OUTPUT_TOKENS = 1024
/** Titles are optional background work, bounded independently of the main turn. */
export const CHAT_TITLE_TIMEOUT_MS = 15_000
/** Bound title context without including tools, retrieved documents or model reasoning. */
export const CHAT_TITLE_MAX_INPUT_CHARACTERS = 1200
