import { ProjectLink } from './ProjectLink'
import { readingTextPositions, useReadingInteractions, type ReadingInteractions } from './reading-interactions'
import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DocumentScrollbar, type DocumentScrollMetrics } from './DocumentScrollbar'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Element, ElementContent, Root } from 'hast'
import type { WritingPreferences } from '../../../shared/manuscript'
import { writingLayoutStyle, writingSourceLineCount } from './writing-layout'


// Keep source line numbers stable even when Markdown hides syntax or wraps text.
function readingSourceLines(lineCount: number) {
  return () => (tree: Root) => {
    const children: Element[] = []
    const row = (start: number, end: number, block?: ElementContent): Element => ({
      type: 'element', tagName: 'div',
      properties: { className: ['writing-reading-row'], style: `min-height: calc(var(--writing-line-height) * ${end - start + 1})` },
      children: [
        { type: 'element', tagName: 'div', properties: { className: ['writing-reading-gutter'], ariaHidden: 'true' }, children: Array.from({ length: end - start + 1 }, (_, index) => ({
          type: 'element' as const, tagName: 'span', properties: { className: ['writing-reading-line-number'] }, children: [{ type: 'text' as const, value: String(start + index) }]
        })) },
        { type: 'element', tagName: 'div', properties: { className: ['writing-reading-content'] }, children: block ? [block] : [] }
      ]
    })
    let nextLine = 1
    for (const child of tree.children) {
      if (child.type === 'doctype' || !child.position) continue
      const { start, end } = child.position
      if (start.line > nextLine) children.push(row(nextLine, start.line - 1))
      children.push(row(start.line, end.line, child))
      nextLine = end.line + 1
    }
    if (nextLine <= lineCount) children.push(row(nextLine, lineCount))
    tree.children = children
  }
}

export function MarkdownReading({ content, preferences, label, ...interactions }: { content: string; preferences: WritingPreferences; label?: string } & ReadingInteractions) {
  const lineCount = useMemo(() => writingSourceLineCount(content), [content])
  const scrollRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const contentId = useId()
  const [metrics, setMetrics] = useState<DocumentScrollMetrics>({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })
  const interactionLayer = useReadingInteractions(scrollRef, bodyRef, content, interactions)
  const renderedContent = useMemo(() => <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[readingTextPositions(content, interactions.selectedTextContext), readingSourceLines(lineCount)]} components={{ img: ({ alt }) => <span className="aw-text-muted">[图片：{alt ?? ''}]</span>, a: ({ children, href }) => <ProjectLink href={href}>{children}</ProjectLink> }}>{content}</ReactMarkdown>, [content, lineCount, interactions.selectedTextContext])
  const measure = () => {
    const node = scrollRef.current
    if (node) setMetrics({ scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight })
  }
  useLayoutEffect(() => {
    measure()
    const observer = new ResizeObserver(measure)
    if (scrollRef.current) observer.observe(scrollRef.current)
    if (bodyRef.current) observer.observe(bodyRef.current)
    return () => observer.disconnect()
  }, [content, preferences])
  return <div className="markdown-reading-surface" style={writingLayoutStyle(preferences, lineCount)}>
    {interactionLayer}
    <article tabIndex={0} ref={scrollRef} id={contentId} onScroll={measure} className={`writing-reading${preferences.showLineNumbers ? ' with-line-numbers' : ''}`} aria-label={label}>
      <div ref={bodyRef}>
        {renderedContent}
      </div>
    </article>
    <DocumentScrollbar {...metrics} controls={contentId} onScroll={top => { if (scrollRef.current) scrollRef.current.scrollTop = top }} />
  </div>
}
