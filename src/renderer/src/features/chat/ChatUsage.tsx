import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/controls'
import { useDismissableLayer } from '../../components/ui/useDismissableLayer'
import ViewportPortal from '../../components/ViewportPortal'
import { displayTokenTotals } from '../../../../shared/token-usage'
import type { ContextBreakdown, UsageReport } from '../../../../shared/ai-contracts'
import { buildTokenUsageTitle, formatTokenCount } from './chat-state'

export function ChatUsage({ usage, contextTokens, contextBreakdown, contextWindow, scope }: {
  usage: UsageReport; contextTokens?: number | null; contextBreakdown?: ContextBreakdown; contextWindow?: number; scope: string
}) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0, width: 300 })
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const id = useId()
  useDismissableLayer(panel, open, () => setOpen(false), trigger)
  useEffect(() => setOpen(false), [scope])
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(320, window.innerWidth - 24)
      const height = panel.current?.offsetHeight ?? 240
      setPosition({ width, left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)),
        top: Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - height - 12)) })
    }
    place()
    closeButton.current?.focus()
    const observer = new ResizeObserver(place)
    if (panel.current) observer.observe(panel.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open])

  const total = displayTokenTotals(usage.usage).total_tokens
  const windowKnown = typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0
  const tokensKnown = typeof contextTokens === 'number' && Number.isFinite(contextTokens) && contextTokens >= 0
  const percent = windowKnown && tokensKnown ? contextTokens / contextWindow * 100 : null
  const percentText = percent === null ? windowKnown ? '待更新' : '未知' : `≈${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(percent)}%`
  const close = () => { setOpen(false); trigger.current?.focus() }

  return <div className="chat-usage">
    <Button ref={trigger} className="chat-usage-trigger" aria-label={`上下文占用 ${percentText}，点击查看用量详情`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>
      <span className="chat-usage-line"><svg className="chat-context-ring" viewBox="0 0 20 20" aria-hidden="true"><circle className="chat-context-track" cx="10" cy="10" r="7" /><circle className="chat-context-fill" cx="10" cy="10" r="7" pathLength="100" strokeDasharray={`${Math.min(100, percent ?? 0)} 100`} /></svg><span className="aw-text-muted">上下文</span><span>{percentText}</span></span>
    </Button>
    {open && <ViewportPortal><div ref={panel} id={id} className="aw-popover chat-usage-popup" role="dialog" aria-label="会话用量详情" style={position}>
      <div className="chat-usage-heading"><span>会话用量</span><IconButton ref={closeButton} label="关闭用量详情" onClick={close}><X size={14} /></IconButton></div>
      <div className="chat-usage-context">
        <div className="chat-usage-detail"><span>当前上下文（估算）</span><span>{percentText}</span></div>
        <div className="aw-text-muted">{tokensKnown ? `≈${formatTokenCount(contextTokens)}` : '待更新'} / {windowKnown ? formatTokenCount(contextWindow) : '窗口未知'} tokens</div>
        {percent !== null && <div className="chat-context-meter" role="progressbar" aria-label="上下文窗口占用" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)}><span style={{ width: `${Math.min(100, percent)}%` }} /></div>}
        <dl className="chat-context-breakdown" aria-label="上下文固定内容估算">
          {([
            ['systemPrompt', '系统提示词'],
            ['toolDescriptions', '工具描述'],
            ['skillDescriptions', 'Skills 描述'],
          ] as const).map(([key, label]) => <div key={key} className="chat-usage-detail">
            <dt>{label}</dt><dd>{contextBreakdown ? `≈${formatTokenCount(contextBreakdown[key])} tokens` : '待更新'}</dd>
          </div>)}
        </dl>
      </div>
      <div className="chat-usage-detail"><span className="aw-text-muted">累计消耗</span><span>{formatTokenCount(total)} tokens</span></div>
      <pre className="chat-usage-breakdown">{buildTokenUsageTitle(usage)}</pre>
    </div></ViewportPortal>}
  </div>
}
