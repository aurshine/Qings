import { ProjectLink } from './ProjectLink'
import { Button } from './ui/controls'
import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { Element, Root } from 'hast'
import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'
import { showToast } from '../utils/toastManager'

interface MarkdownContentProps {
  source?: string
  content: string
  isStreaming?: boolean
}

function getTextContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(getTextContent).join('')
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return getTextContent(node.props.children)
  }
  return ''
}

function getCodeLanguage(node: React.ReactNode) {
  if (!React.isValidElement<{ className?: string }>(node)) return '代码'
  const match = node.props.className?.match(/language-([^\s]+)/)
  return match?.[1] ?? '代码'
}

function hasCodeClass(node: React.ReactNode, className: string) {
  return React.isValidElement<{ className?: string }>(node)
    && node.props.className?.split(/\s+/).includes(className)
}

function normalizeLatexDelimiters(content: string) {
  const protectedMarkdown = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g
  return content.split(protectedMarkdown).map((segment, index) => {
    if (index % 2 === 1) return segment
    return segment
      .replace(/\\\[([\s\S]*?)\\\]/g, (_match, expression: string) => `\n$$\n${expression.trim()}\n$$\n`)
      .replace(/\\\(([\s\S]*?)\\\)/g, (_match, expression: string) => `$${expression.trim()}$`)
  }).join('')
}

const markdownSanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ['className', /^language-./, 'math-inline', 'math-display'],
    ],
  },
}

function rehypeWithoutHoverTitles() {
  return function removeTitles(parent: Root | Element) {
    for (const child of parent.children) {
      if (child.type !== 'element') continue
      delete child.properties.title
      removeTitles(child)
    }
  }
}

const MarkdownCodeBlock: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children }) => {
  const [copied, setCopied] = useState(false)

  if (hasCodeClass(children, 'math-display')) {
    return <div className="chat-math-display">{children}</div>
  }

  const handleCopy = async () => {
    const content = getTextContent(children).replace(/\n$/, '')
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      console.error('[MarkdownContent] copy code block failed:', error)
      showToast('error', '复制框内内容失败')
    }
  }

  return (
    <div className="chat-code-block">
      <div className="chat-code-toolbar">
        <span>{getCodeLanguage(children)}</span>
        <Button type="button" onClick={handleCopy} aria-label="复制框内内容">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? '已复制' : '复制'}</span>
        </Button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

/**
 * Render model output through the unified/remark AST pipeline.
 * Raw HTML is not enabled, and rehype-sanitize provides a second allow-list
 * boundary before React creates elements. This replaces string-built HTML and
 * dangerouslySetInnerHTML.
 */
export const MarkdownContent: React.FC<MarkdownContentProps> = ({ content, isStreaming, source }) => (
  <div className="chat-markdown">
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeSanitize, markdownSanitizeSchema], [rehypeKatex, { throwOnError: false, strict: false }], rehypeWithoutHoverTitles]}
      components={{
        a: ({ children, href }) => <ProjectLink href={href} source={source}>{children}</ProjectLink>,
        img: ({ alt }) => <>{alt ?? ''}</>,
        pre: MarkdownCodeBlock,
      }}
    >
      {normalizeLatexDelimiters(content)}
    </ReactMarkdown>
    {isStreaming && <span className="chat-stream-cursor">|</span>}
  </div>
)
