import React, { createContext, useContext } from 'react'
import { workspaceAreas } from '../../../shared/workspace-area'

export const ProjectLinkContext = createContext<(path: string, line?: number) => void>(() => {})

function linkLine(href: string) {
  const fragment = href.substring(href.indexOf('#'))
  const match = /^#L([1-9]\d*)(?:-L([1-9]\d*))?$/.exec(fragment)
  if (!match) return
  const first = Number(match[1])
  const last = Number(match[2] ?? match[1])
  return Number.isSafeInteger(last) && first <= last ? first : undefined
}

export function projectLink(href: string, source?: string | null) {
  if (!href || href.startsWith('//') || /^[a-z][\w+.-]*:/i.test(href)) return
  const raw = href.split(/[?#]/, 1)[0]
  if (!raw) return
  const parts = raw.startsWith('/') || !source ? [] : source.split('/').slice(1, source.endsWith('.md') ? -1 : undefined)
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (!parts.pop()) return
      continue
    }
    let name: string
    try { name = decodeURIComponent(segment) } catch { return }
    if (/[/\\:\x00-\x1f]/.test(name) || name === '.' || name === '..') return
    parts.push(name)
  }
  if (parts.length < 2 || !(parts[0] === 'skill' || workspaceAreas.some(area => area === parts[0]))) return
  return { path: '/' + parts.join('/'), line: linkLine(href) }
}

// The live preview widget applies encodeURI even to already escaped Markdown URLs.
export function editorLink(target: EventTarget, source: string | null) {
  const href = (target as Element).closest('a.cm-link-widget')?.getAttribute('href')
  if (!href) return
  let url: string
  try { url = decodeURI(href) } catch { return }
  return projectLink(url.replace(/^<(.+)>$/, '$1'), source)
}

export function ProjectLink({ href, source, children }: { href?: string; source?: string | null; children: React.ReactNode }) {
  const open = useContext(ProjectLinkContext)
  const target = href && projectLink(href, source)
  if (target) return <a href={href} onClick={event => { event.preventDefault(); open(target.path, target.line) }}
    onAuxClick={event => event.preventDefault()}>{children}</a>
  if (href && /^(?:https?:\/\/|mailto:|#)/i.test(href)) return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
  return <>{children}</>
}
