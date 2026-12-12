import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Database, X, Zap } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/controls'
import { useDismissableLayer } from '../../components/ui/useDismissableLayer'
import ViewportPortal from '../../components/ViewportPortal'
import { displayTokenTotals } from '../../../../shared/token-usage'
import type { ContextBreakdown, UsageReport } from '../../../../shared/ai-contracts'
import { formatTokenCount } from './chat-state'

interface ChatUsageProps {
  usage: UsageReport
  outputTokensPerSecond?: number
  contextTokens?: number | null
  contextBreakdown?: ContextBreakdown
  lastInputTokens?: number
  contextWindow?: number
}

const decimalFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
const compactFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function UsageDetails({ rows, className = '', label }: {
  rows: ReadonlyArray<readonly [string, string]>, className?: string, label?: string
}) {
  return <dl className={`chat-usage-details ${className}`} aria-label={label}>
    {rows.map(([name, value]) => <div key={name} className="chat-usage-detail">
      <dt>{name}</dt><dd>{value}</dd>
    </div>)}
  </dl>
}

export function ChatUsage({ usage, outputTokensPerSecond, contextTokens, contextBreakdown, lastInputTokens, contextWindow }: ChatUsageProps) {
  const [open, setOpen] = useState<'context' | 'total' | null>(null)
  const [position, setPosition] = useState<CSSProperties>({})
  const row = useRef<HTMLDivElement>(null)
  const contextTrigger = useRef<HTMLButtonElement>(null)
  const totalTrigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const id = useId()
  const trigger = open === 'total' ? totalTrigger : contextTrigger
  useDismissableLayer(panel, open !== null, () => setOpen(null), trigger, target => Boolean(row.current?.contains(target)))
  useLayoutEffect(() => {
    if (!open) return
    const anchor = trigger.current
    if (!anchor) return
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(320, window.innerWidth - 24)
      const above = rect.top - 20
      const below = window.innerHeight - rect.bottom - 20
      const vertical = above >= below
        ? { bottom: window.innerHeight - rect.top + 8, maxHeight: above }
        : { top: rect.bottom + 8, maxHeight: below }
      setPosition({ width, left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)), ...vertical })
    }
    place()
    closeButton.current?.focus({ preventScroll: true })
    const observer = new ResizeObserver(place)
    if (row.current) observer.observe(row.current)
    if (contextTrigger.current) observer.observe(contextTrigger.current)
    if (totalTrigger.current) observer.observe(totalTrigger.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, trigger])

  const { input, output, cacheRead, cacheWrite } = usage.usage
  const { prompt_tokens: prompt, total_tokens: total } = displayTokenTotals(usage.usage)
  const cacheHit = prompt > 0 ? `${decimalFormat.format(cacheRead / prompt * 100)}%` : undefined
  const outputRate = outputTokensPerSecond === undefined ? undefined
    : `${outputTokensPerSecond < 0.1 ? '<0.1' : decimalFormat.format(outputTokensPerSecond)} tok/s`
  const windowKnown = typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0
  const tokensKnown = typeof contextTokens === 'number' && Number.isFinite(contextTokens) && contextTokens >= 0
  const percent = windowKnown && tokensKnown ? contextTokens / contextWindow * 100 : null
  const fill = Math.min(100, percent ?? 0)
  const percentText = percent === null ? windowKnown ? '待更新' : '未知' : `≈${decimalFormat.format(percent)}%`
  const breakdownValue = (value?: number) => value === undefined ? '待更新'
    : `${contextBreakdown?.source === 'estimate' ? '≈' : ''}${formatTokenCount(value)} tokens`
  const dialogLabel = open === 'context' ? '上下文详情' : '会话用量详情'
  const close = () => {
    setOpen(null)
    trigger.current?.focus({ preventScroll: true })
  }

  return <div ref={row} className="chat-usage" role="group" aria-label="聊天统计">
    {outputRate && <span className="chat-output-rate"><Zap size={13} aria-hidden="true" /><span className="sr-only">平均输出 </span>{outputRate}</span>}

    {total > 0 && <Button ref={totalTrigger} className="chat-usage-trigger chat-total-trigger"
      aria-label={`累计消耗 ${formatTokenCount(total)} tokens`} aria-haspopup="dialog"
      aria-expanded={open === 'total'} aria-controls={open === 'total' ? id : undefined}
      onClick={() => setOpen(value => value === 'total' ? null : 'total')}>
      <Database size={13} aria-hidden="true" />{compactFormat.format(total)}
      {cacheHit !== undefined && <span className="chat-cache-hit">缓存 {cacheHit}</span>}
    </Button>}
    <Button ref={contextTrigger} className="chat-usage-trigger chat-context-trigger" data-warning={fill >= 80 || undefined}
      aria-label={`上下文占用 ${percentText}`} aria-haspopup="dialog"
      aria-expanded={open === 'context'} aria-controls={open === 'context' ? id : undefined}
      onClick={() => setOpen(value => value === 'context' ? null : 'context')}>
      <svg className="chat-context-ring" viewBox="0 0 20 20" aria-hidden="true">
        <circle className="chat-context-track" cx="10" cy="10" r="7" />
        {fill > 0 && <circle className="chat-context-fill" cx="10" cy="10" r="7" pathLength="100" strokeDasharray={`${fill} 100`} />}
      </svg>
      <span>{percentText}</span>
    </Button>
    {open && <ViewportPortal><div ref={panel} id={id} className="aw-popover chat-usage-popup" role="dialog" aria-label={dialogLabel} style={position}>
      <div className="chat-usage-heading">
        <span>{dialogLabel}</span>
        <IconButton ref={closeButton} label="关闭用量详情" onClick={close}><X size={14} /></IconButton>
      </div>
      {open === 'context' ? <>
        <div className="chat-usage-detail"><span>当前上下文（估算）</span><span>{percentText}</span></div>
        <div className="aw-text-muted">{tokensKnown ? `≈${formatTokenCount(contextTokens)}` : '待更新'} / {windowKnown ? formatTokenCount(contextWindow) : '窗口未知'} tokens</div>
        {percent !== null && <div className="chat-context-meter" data-warning={fill >= 80 || undefined} role="progressbar" aria-label="上下文窗口占用"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill} aria-valuetext={percentText}><span style={{ width: `${fill}%` }} /></div>}
        <UsageDetails className="chat-context-breakdown" label={contextBreakdown?.source === 'api' ? '固定内容 API 计数' : '固定内容估算'} rows={[
          ['系统提示词', breakdownValue(contextBreakdown?.systemPrompt)],
          ['工具定义', breakdownValue(contextBreakdown?.toolDefinitions)],
          ['系统与工具', breakdownValue(contextBreakdown && contextBreakdown.systemPrompt + contextBreakdown.toolDefinitions)],
        ]} />
        <UsageDetails rows={[
          ['最近一次输入', lastInputTokens === undefined ? '待更新' : `${formatTokenCount(lastInputTokens)} tokens`],
        ]} />
      </> : <>
        <div className="chat-usage-detail"><span>累计消耗</span><strong>{formatTokenCount(total)} tokens</strong></div>
        <UsageDetails rows={[
          ['未缓存输入', `${formatTokenCount(input)} tokens`],
          ['缓存读取', `${formatTokenCount(cacheRead)} tokens`],
          ['缓存写入', `${formatTokenCount(cacheWrite)} tokens`],
          ['输出', `${formatTokenCount(output)} tokens`],
          ...(cacheHit === undefined ? [] : [['缓存命中', cacheHit] as const]),
          ...(outputRate === undefined ? [] : [['平均输出', outputRate] as const]),
        ]} />
      </>}
    </div></ViewportPortal>}
  </div>
}
