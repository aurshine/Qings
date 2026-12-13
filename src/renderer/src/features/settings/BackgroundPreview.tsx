import { useLayoutEffect, useRef, useState } from 'react'
import { Move } from 'lucide-react'
import { Button } from '../../components/ui/controls'
import { backgroundStyle } from '../../themes/appThemes'
import { BACKGROUND_LIMITS, type BackgroundPreferences } from '../../../../shared/project-ui-state'

type PreviewProps = {
  image: string
  background: BackgroundPreferences
  positioning: boolean
  onChoose: () => void
  onPatch: (patch: Partial<BackgroundPreferences>) => void
}

const [min, max] = BACKGROUND_LIMITS.position
const bounded = (value: number) => Math.max(min, Math.min(max, value))

export default function BackgroundPreview({ image, background, positioning, onChoose, onPatch }: PreviewProps) {
  const frame = useRef<HTMLButtonElement>(null)
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const drag = useRef<{ x: number; y: number; dx: number; dy: number; left: number; top: number } | null>(null)
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight, scale: 0 })
  const { bgX, bgY, bgZoom } = background

  useLayoutEffect(() => {
    const element = new Image()
    element.onload = () => setSource(element)
    element.src = image
    return () => { element.onload = null; drag.current = null }
  }, [image])

  // Scale lengths instead of transforming the backdrop-filter ancestor.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      const { innerWidth: width, innerHeight: height } = window
      setViewport({ width, height, scale: frame.current!.getBoundingClientRect().width / width })
    })
    observer.observe(frame.current!)
    observer.observe(document.documentElement)
    return () => observer.disconnect()
  }, [])

  const style = backgroundStyle(image, background)
  if (background.bgMode === 'tile' && source) style.backgroundSize = source.naturalWidth * viewport.scale + 'px'
  return <Button ref={frame} className="aw-background-preview" data-positioning={positioning || undefined}
    style={{ aspectRatio: viewport.width / viewport.height, maxWidth: 300 * viewport.width / viewport.height }}
    aria-label={positioning ? '移动背景图片' : '选择背景图片'}
    onClick={() => { if (!positioning) onChoose() }}
    onKeyDown={event => {
      if (!positioning) return
      const step = event.shiftKey ? 10 : 2
      switch (event.key) {
        case 'ArrowLeft': onPatch({ bgX: bounded(bgX + step) }); break
        case 'ArrowRight': onPatch({ bgX: bounded(bgX - step) }); break
        case 'ArrowUp': onPatch({ bgY: bounded(bgY + step) }); break
        case 'ArrowDown': onPatch({ bgY: bounded(bgY - step) }); break
        default: return
      }
      event.preventDefault()
    }}
    onPointerDown={event => {
      if (!positioning || !source || event.button !== 0 || !event.isPrimary) return
      const ratio = source.naturalWidth / source.naturalHeight
      const { width, height } = event.currentTarget.getBoundingClientRect()
      const extraX = Math.max(width, height * ratio) * bgZoom - width
      const extraY = Math.max(height, width / ratio) * bgZoom - height
      drag.current = {
        x: event.clientX, y: event.clientY, left: bgX, top: bgY,
        dx: extraX >= 1 ? 100 / extraX : 0, dy: extraY >= 1 ? 100 / extraY : 0,
      }
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      const start = drag.current
      if (!positioning || !start || !event.currentTarget.hasPointerCapture(event.pointerId)) return
      onPatch({
        bgX: bounded(start.left - (event.clientX - start.x) * start.dx),
        bgY: bounded(start.top - (event.clientY - start.y) * start.dy),
      })
    }}
    onLostPointerCapture={() => { drag.current = null }}>
    <span className="aw-preview-window" aria-hidden="true"
      style={{ '--aw-blur': background.glassBlur * viewport.scale + 'px' } as React.CSSProperties}>
      <span className="aw-background-image" style={style} />
      <span className="aw-background-sample">
        <span><b>文稿</b>序章<strong>第一章</strong>第二章</span>
        <span><b>第一章　潮声</b>黄昏时，海面起了雾。<br />她沿着石阶走向灯塔，听见远处传来一声汽笛。</span>
        <span><b>助手</b><i /><i /><i /></span>
      </span>
    </span>
    {positioning && <Move size={20} aria-hidden="true" />}
  </Button>
}
