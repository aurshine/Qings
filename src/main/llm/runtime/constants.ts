/** Output headroom retained by Pi compaction: tokens, capped by window fraction. */
export const COMPACTION_RESERVE_TOKENS = 16384
export const COMPACTION_RESERVE_WINDOW_RATIO = 0.2
/** Recent conversation retained after compaction: tokens and window fraction. */
export const COMPACTION_KEEP_RECENT_TOKENS = 20000
export const COMPACTION_KEEP_RECENT_WINDOW_RATIO = 0.25
