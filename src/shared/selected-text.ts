/** Coordinates use the editor's UTF-16 offsets and read's one-based lines. */
export function selectedTextLines(source: string, startOffset: number, endOffset: number): { offset: number; limit: number } {
  const offset = source.slice(0, startOffset).split('\n').length
  const lastLine = source.slice(0, Math.max(startOffset, endOffset - 1)).split('\n').length
  return { offset, limit: lastLine - offset + 1 }
}
