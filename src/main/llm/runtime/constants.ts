/** Output headroom retained by Pi compaction: tokens, capped by window fraction. */
export const COMPACTION_RESERVE_TOKENS = 16384
export const COMPACTION_RESERVE_WINDOW_RATIO = 0.2
/** Recent conversation retained after compaction: tokens and window fraction. */
export const COMPACTION_KEEP_RECENT_TOKENS = 20000
export const COMPACTION_KEEP_RECENT_WINDOW_RATIO = 0.25
/** Pi retry count and delay bounds in milliseconds. */
export const PI_MAX_RETRIES = 2
export const PI_RETRY_BASE_DELAY_MS = 100
export const PI_MAX_AGENT_DELAY_MS = 1000
