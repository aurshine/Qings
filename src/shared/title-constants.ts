/** Titles and project display names count Unicode code points, after trimming. */
export const TITLE_MAX_LENGTH = 20

export function countTitleCharacters(value: string): number {
  return Array.from(value).length
}

export function validateTitleLength(value: string, label: string): void {
  if (countTitleCharacters(value) > TITLE_MAX_LENGTH) throw new Error(`${label}不能超过 ${TITLE_MAX_LENGTH} 个字符`)
}
