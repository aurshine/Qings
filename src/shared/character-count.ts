/** Non-whitespace Unicode code points, including punctuation and Markdown syntax. */
export function characterCount(content: string): number {
  let count = 0
  let precedingHigh = false
  for (let index = 0; index < content.length; index++) {
    const code = content.charCodeAt(index)
    if (code === 32 || (code >= 9 && code <= 13) || code === 0x00a0 || code === 0x1680
      || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029
      || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff) continue
    // Preserve the established remove-whitespace-then-count semantics, including
    // surrogate halves separated by whitespace. No intermediate string/array.
    if (!(precedingHigh && code >= 0xdc00 && code <= 0xdfff)) count++
    precedingHigh = code >= 0xd800 && code <= 0xdbff
  }
  return count
}
