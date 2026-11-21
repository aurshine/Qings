export function manuscriptOutline(content: string): Array<{ title: string; line: number; level: number }> {
  const headings: Array<{ title: string; line: number; level: number }> = []
  let fence = ''
  let frontmatter = false
  const lines = content.split('\n')
  lines.forEach((line, index) => {
    if (index === 0 && line.trim() === '---') { frontmatter = true; return }
    if (frontmatter) { if (/^(---|\.\.\.)\s*$/.test(line)) frontmatter = false; return }
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) { if (!fence) fence = marker; else if (marker[0] === fence[0] && marker.length >= fence.length) fence = ''; return }
    if (fence) return
    const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) headings.push({ title: match[2], line: index + 1, level: match[1].length })
    else if (index > 0 && /^ {0,3}(=+|-+)\s*$/.test(line) && lines[index - 1].trim() && !/^\s*#/.test(lines[index - 1])) {
      headings.push({ title: lines[index - 1].trim(), line: index, level: line.trim()[0] === '=' ? 1 : 2 })
    }
  })
  return headings
}
