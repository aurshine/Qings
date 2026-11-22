import React, { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Check, Copy, X } from 'lucide-react'
import type { Element as HastElement, ElementContent, Root } from 'hast'
import type { SelectedTextContext } from '../global'
import { selectedTextLines } from '../../../shared/selected-text'
import { characterCount } from '../../../shared/character-count'
import ViewportPortal from './ViewportPortal'
import { Button } from './ui/controls'
import { MenuSurface } from './ui/Menu'
import { showToast } from '../utils/toastManager'
import '../styles/reading-interactions.css'

export interface ReadingInteractions {
  filePath?: string | null
  selectedTextContext?: SelectedTextContext | null
  onSelectedTextChange?: (context: SelectedTextContext | null) => void
  onSelectionCount?: (count: number) => void
}

// Map rendered text back to source, including escaped punctuation and entities.
function sourceBoundaries(value: string, source: string, start: number, literal = false, inlineCode = false): number[] | null {
  const boundaries = [start]
  let rendered = '', index = 0
  const decoder = document.createElement('textarea')
  while (index < source.length) {
    let token = source[index], length = 1
    if (!literal && token === '\\' && /^[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]$/.test(source[index + 1] ?? '')) {
      token = source[index + 1]; length = 2
    } else if (!literal && token === '&') {
      const entity = /^&(?:#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/.exec(source.slice(index))?.[0]
      if (entity) { decoder.innerHTML = entity; token = decoder.value; length = entity.length }
    } else if (token === '\r') {
      token = inlineCode ? ' ' : '\n'; length = source[index + 1] === '\n' ? 2 : 1
    } else if (inlineCode && token === '\n') {
      token = ' '
    }
    rendered += token
    for (let offset = 0; offset < token.length; offset++) boundaries.push(start + index + (offset === token.length - 1 ? length : 0))
    index += length
  }
  return rendered === value ? boundaries : null
}

export function readingTextPositions(content: string, context?: SelectedTextContext | null) {
  return () => (tree: Root) => {
    const visit = (parent: Root | HastElement) => {
      parent.children = parent.children.map(child => {
        if (child.type === 'element') { visit(child); return child }
        if (child.type !== 'text') return child
        const code = parent.type === 'element' && parent.tagName === 'code'
        const position = child.position ?? (code ? parent.position : undefined)
        if (position?.start.offset === undefined || position.end.offset === undefined) return child
        let start = position.start.offset, source = content.slice(start, position.end.offset)
        let inlineCode = false
        if (code) {
          const ticks = /^`+/.exec(source)?.[0]
          if (ticks && source.endsWith(ticks)) {
            inlineCode = true; start += ticks.length; source = source.slice(ticks.length, -ticks.length)
            if (/^[ \r\n].*[ \r\n]$/s.test(source) && /[^ \r\n]/.test(source)) { start++; source = source.slice(1, -1) }
          }
        }
        const offsets = sourceBoundaries(child.value, source, start, code, inlineCode)
        if (!offsets) return { type: 'element', tagName: 'span', properties: { 'data-source-unmapped': 'true' }, children: [child] } as HastElement
        const segments: ElementContent[] = []
        let from = 0
        const valid = context && content.slice(context.startOffset, context.endOffset) === context.text
        while (from < child.value.length) {
          const highlighted = Boolean(valid && offsets[from] >= context!.startOffset && offsets[from + 1] <= context!.endOffset)
          let to = from + 1
          while (to < child.value.length && Boolean(valid && offsets[to] >= context!.startOffset && offsets[to + 1] <= context!.endOffset) === highlighted) to++
          segments.push({ type: 'element', tagName: 'span', properties: { 'data-source-offsets': JSON.stringify(offsets.slice(from, to + 1)), ...(highlighted ? { className: ['selected-text-highlight'] } : {}) }, children: [{ type: 'text', value: child.value.slice(from, to) }] })
          from = to
        }
        return { type: 'element', tagName: 'span', properties: {}, children: segments } as HastElement
      })
    }
    visit(tree)
  }
}

function sourceOffset(node: Node, offset: number, boundary: 'start' | 'end' = 'end'): number | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
  const span = element?.closest<HTMLElement>('[data-source-offsets]')
  if (!span || !span.contains(node)) {
    if (!(node instanceof HTMLElement)) return null
    const point = document.createRange(); point.setStart(node, offset); point.collapse(true)
    const spans = Array.from(node.querySelectorAll<HTMLElement>('[data-source-offsets], [data-source-unmapped]'))
    if (boundary === 'end') spans.reverse()
    for (const candidate of spans) {
      const text = candidate.firstChild
      if (!text) continue
      if ((boundary === 'start' && point.comparePoint(text, text.textContent!.length) > 0) || (boundary === 'end' && point.comparePoint(text, 0) < 0)) {
        if (!candidate.dataset.sourceOffsets) return null
        const offsets = JSON.parse(candidate.dataset.sourceOffsets) as number[]
        return boundary === 'start' ? offsets[0] : offsets[offsets.length - 1]
      }
    }
    return null
  }
  const prefix = document.createRange()
  prefix.selectNodeContents(span)
  prefix.setEnd(node, offset)
  const offsets = JSON.parse(span.dataset.sourceOffsets!) as number[]
  return offsets[prefix.toString().length] ?? null
}

interface SelectionBox { left: number; top: number; width: number; height: number }

export function useReadingInteractions(articleRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLDivElement | null>, content: string, options: ReadingInteractions) {
  const [boxes, setBoxes] = useState<SelectionBox[]>([])
  const [focused, setFocused] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const selected = useRef<{ text: string; context: SelectedTextContext | null } | null>(null)
  const menuSelection = useRef<{ range: Range; text: string; context: SelectedTextContext | null } | null>(null)
  const latest = useRef(options)
  latest.current = options
  useLayoutEffect(() => {
    const article = articleRef.current, body = bodyRef.current
    if (!article || !body) return
    let frame = 0
    const measure = () => {
      const selection = window.getSelection()
      const belongs = selection?.rangeCount && body.contains(selection.anchorNode) && body.contains(selection.focusNode)
      const range = belongs ? selection.getRangeAt(0) : null
      const text = belongs ? selection!.toString() : ''
      const active = article.contains(document.activeElement) && document.hasFocus()
      setFocused(active)
      article.dataset.selectionManaged = String(Boolean(text))
      const focusOffset = belongs ? sourceOffset(selection!.focusNode!, selection!.focusOffset) : null
      if (focusOffset !== null) {
        const line = content.slice(0, focusOffset).split(/\r\n|\r|\n/).length
        article.querySelectorAll<HTMLElement>('.writing-reading-line-number').forEach(node => { node.dataset.active = String(Number(node.textContent) === line) })
      }
      if (!range || !text) { setBoxes([]); selected.current = null; latest.current.onSelectionCount?.(0); return }
      const startOffset = sourceOffset(range.startContainer, range.startOffset, 'start')
      const endOffset = sourceOffset(range.endContainer, range.endOffset)
      const sourcePath = latest.current.filePath
      const context = sourcePath && startOffset !== null && endOffset !== null && endOffset > startOffset ? {
        text: content.slice(startOffset, endOffset), startOffset, endOffset,
        ...selectedTextLines(content, startOffset, endOffset),
        sourcePath,
        sequence: (latest.current.selectedTextContext?.sequence ?? 0) + 1,
      } : null
      selected.current = { text, context }
      latest.current.onSelectionCount?.(characterCount(text))
      const surface = article.parentElement!.getBoundingClientRect()
      const lineHeight = Number.parseFloat(getComputedStyle(article).lineHeight)
      const next: SelectionBox[] = []
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
      const rects: DOMRect[] = []
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.parentElement?.closest('.writing-reading-gutter') || !range.intersectsNode(node)) continue
        const piece = document.createRange(); piece.selectNodeContents(node)
        if (node === range.startContainer) piece.setStart(node, range.startOffset)
        if (node === range.endContainer) piece.setEnd(node, range.endOffset)
        if (!piece.collapsed) rects.push(...Array.from(piece.getClientRects()))
      }
      for (const rect of rects) {
        if (rect.width < .1 || rect.height < .1 || rect.bottom < surface.top || rect.top > surface.bottom) continue
        const height = Math.max(lineHeight, rect.height)
        const box = { left: rect.left - surface.left, top: rect.top - surface.top - (height - rect.height) / 2, width: rect.width, height }
        const previous = next.find(item => Math.abs(item.top - box.top) < 1 && Math.abs(item.height - box.height) < 1 && item.left <= box.left + box.width && item.left + item.width >= box.left)
        if (previous) { const right = Math.max(previous.left + previous.width, box.left + box.width); previous.left = Math.min(previous.left, box.left); previous.width = right - previous.left }
        else next.push(box)
      }
      setBoxes(next)
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    const snapshot = () => {
      const selection = window.getSelection()
      menuSelection.current = selected.current && selection?.rangeCount ? { ...selected.current, range: selection.getRangeAt(0).cloneRange() } : null
    }
    const openMenu = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest('.writing-reading-content')) return
      event.preventDefault(); article.focus({ preventScroll: true }); measure(); snapshot(); setMenu({ x: event.clientX, y: event.clientY })
    }
    const key = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault()
        const range = document.createRange(); range.selectNodeContents(body)
        const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range); schedule()
      } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault(); measure(); snapshot()
        const rect = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).getBoundingClientRect() : article.getBoundingClientRect()
        setMenu({ x: rect.left, y: rect.bottom })
      }
    }
    article.addEventListener('contextmenu', openMenu)
    article.addEventListener('keydown', key)
    article.addEventListener('scroll', schedule)
    document.addEventListener('selectionchange', schedule)
    document.addEventListener('focusin', schedule)
    document.addEventListener('focusout', schedule)
    window.addEventListener('focus', schedule)
    window.addEventListener('blur', schedule)
    const observer = new ResizeObserver(schedule); observer.observe(article); observer.observe(body)
    const styleObserver = new MutationObserver(schedule); styleObserver.observe(article, { attributes: true, attributeFilter: ['style', 'class'] })
    schedule()
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); styleObserver.disconnect()
      article.removeEventListener('contextmenu', openMenu); article.removeEventListener('keydown', key); article.removeEventListener('scroll', schedule)
      document.removeEventListener('selectionchange', schedule); document.removeEventListener('focusin', schedule); document.removeEventListener('focusout', schedule)
      window.removeEventListener('focus', schedule); window.removeEventListener('blur', schedule)
      latest.current.onSelectionCount?.(0)
    }
  }, [articleRef, bodyRef, content])
  const restoreFocus = () => articleRef.current?.focus({ preventScroll: true })
  return <>
    <div className="reading-selection-layer" aria-hidden="true" data-focused={focused}>{boxes.map((box, index) => {
      const above = boxes.find(other => Math.abs(other.top + other.height - box.top) < 1)
      const below = boxes.find(other => Math.abs(box.top + box.height - other.top) < 1)
      return <div className="reading-selection-box" style={{ ...box,
        borderTopLeftRadius: above && Math.abs(above.left - box.left) < 1 ? 0 : 3,
        borderTopRightRadius: above && Math.abs(above.left + above.width - box.left - box.width) < 1 ? 0 : 3,
        borderBottomLeftRadius: below && Math.abs(below.left - box.left) < 1 ? 0 : 3,
        borderBottomRightRadius: below && Math.abs(below.left + below.width - box.left - box.width) < 1 ? 0 : 3,
      }} key={index} />
    })}</div>
    {menu && <ViewportPortal><MenuSurface label="正文操作" onClose={() => setMenu(null)} className="fixed z-[100] w-60" style={{ top: menu.y, left: menu.x }}>
      <Button className="reading-operation" disabled={!menuSelection.current?.text} onClick={() => {
        restoreFocus()
        const selection = window.getSelection(), snapshot = menuSelection.current
        if (snapshot) {
          selection?.removeAllRanges(); selection?.addRange(snapshot.range)
          void navigator.clipboard.writeText(snapshot.text).catch(() => {
            restoreFocus()
            selection?.removeAllRanges(); selection?.addRange(snapshot.range)
            if (!document.execCommand('copy')) showToast('error', '复制失败，请使用 Ctrl+C 重试')
          })
        }
      }}><Copy size={14} /><span>复制</span></Button>
      {options.onSelectedTextChange && <>
        <Button className="reading-operation" disabled={!menuSelection.current?.context?.text.trim()} onClick={() => { const context = menuSelection.current?.context; if (context) options.onSelectedTextChange?.(context); restoreFocus() }}><Check size={14} /><span>交给写作助手</span></Button>
        <Button className="reading-operation" disabled={!options.selectedTextContext} onClick={() => { window.getSelection()?.removeAllRanges(); options.onSelectedTextChange?.(null); restoreFocus() }}><X size={14} /><span>取消引用</span></Button>
      </>}
    </MenuSurface></ViewportPortal>}
  </>
}
