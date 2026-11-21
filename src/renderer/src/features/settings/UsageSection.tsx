import { displayTokenTotals } from '../../../../shared/token-usage'
import { Button, SegmentedControl } from '../../components/ui/controls'
import React from 'react'
import { ArrowDownRight, ArrowUpRight, CalendarDays, Database, Layers3, RefreshCw, Sparkles } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import type { TokenUsageRecord } from '../../../../shared/usage-statistics'
import { useModelCatalog } from '../../modelProviders'
import type { SectionProps } from './AppSettings'
import './usage-section.css'

type UsageTotals = { prompt_tokens: number; completion_tokens: number; total_tokens: number }
const ZERO: UsageTotals = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
const formatCount = (value: number) => new Intl.NumberFormat('zh-CN').format(value)
const shortCount = (value: number) => value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 1_000 ? `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}K` : String(value)
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const add = (target: UsageTotals, source: UsageTotals) => {
  target.prompt_tokens += source.prompt_tokens
  target.completion_tokens += source.completion_tokens
  target.total_tokens += source.total_tokens
}

const UsageSection: React.FC<SectionProps> = ({ rootPath }) => {
  const [records, setRecords] = React.useState<TokenUsageRecord[]>([])
  const [range, setRange] = React.useState<7 | 30 | 90>(30)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const requestId = React.useRef(0)

  const refresh = React.useCallback(async () => {
    const currentRequest = ++requestId.current
    setLoading(true)
    setError('')
    setRecords([])
    try {
      const next = rootPath ? await window.electronAPI.getTokenUsage(rootPath) : []
      if (currentRequest === requestId.current) setRecords(next)
    } catch (cause) {
      if (currentRequest === requestId.current) setError(cause instanceof Error ? cause.message : '读取用量失败')
    } finally {
      if (currentRequest === requestId.current) setLoading(false)
    }
  }, [rootPath])
  React.useEffect(() => { void refresh() }, [refresh])

  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - range + 1).getTime()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime()
  const allTime: UsageTotals = { ...ZERO }
  const month: UsageTotals = { ...ZERO }
  const period: UsageTotals = { ...ZERO }
  const byDay = new Map<string, UsageTotals>()
  const byModel = new Map<string, { provider: string; model: string; usage: UsageTotals }>()
  const { providers } = useModelCatalog()
  const providerNames = new Map(providers.map(provider => [provider.id, provider.name]))
  const historicalProviders = new Map<string, string | null>()
  for (const provider of providers) {
    for (const model of provider.models) {
      const current = historicalProviders.get(model.id)
      historicalProviders.set(model.id, current === undefined || current === provider.id ? provider.id : null)
    }
  }

  for (const record of records) {
    add(allTime, displayTokenTotals(record.usage.usage))
    if (record.occurredAt >= monthStart) add(month, displayTokenTotals(record.usage.usage))
    if (record.occurredAt < start || record.occurredAt > Date.now()) continue
    add(period, displayTokenTotals(record.usage.usage))
    const day = dayKey(new Date(record.occurredAt))
    const daily = byDay.get(day) ?? { ...ZERO }
    add(daily, displayTokenTotals(record.usage.usage))
    byDay.set(day, daily)
    const provider = record.provider || historicalProviders.get(record.model) || ''
    const key = `${provider}\0${record.model}`
    const model = byModel.get(key) ?? { provider, model: record.model, usage: { ...ZERO } }
    add(model.usage, displayTokenTotals(record.usage.usage))
    byModel.set(key, model)
  }

  const chart = Array.from({ length: range }, (_, offset) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - range + 1 + offset)
    const usage = byDay.get(dayKey(date)) ?? ZERO
    return { day: dayKey(date), label: `${date.getMonth() + 1}/${date.getDate()}`, 输入: usage.prompt_tokens, 输出: usage.completion_tokens }
  })
  const models = [...byModel.values()].sort((a, b) => b.usage.total_tokens - a.usage.total_tokens)
  const activeDays = [...byDay.values()].filter(item => item.total_tokens > 0).length

  return (
    <div className="usage-page aw-settings-page">
      <div className="aw-page-heading usage-heading">
        <div>
          <h2>Token 用量</h2>
          <p>了解 Qings 中的 AI 使用情况，按日期与模型查看消耗。</p>
        </div>
        <Button variant="secondary" className="usage-refresh" onClick={() => void refresh()} disabled={loading} aria-label="刷新用量">
          <RefreshCw size={15} className={loading ? 'usage-spin' : ''} /> 刷新
        </Button>
      </div>

      {error && <div className="usage-error" role="alert">{error}</div>}
      <div className="usage-cards">
        <div className="usage-card usage-card-primary">
          <div className="usage-card-label"><Database size={16} /> 累计用量</div>
          <div className="usage-card-value">{formatCount(allTime.total_tokens)}</div>
          <div className="usage-card-sub">Token · 启用统计后记录</div>
          <div className="usage-card-split"><span>输入 {shortCount(allTime.prompt_tokens)}</span><span>输出 {shortCount(allTime.completion_tokens)}</span></div>
        </div>
        <div className="usage-card">
          <div className="usage-card-label"><CalendarDays size={16} /> 最近 30 天</div>
          <div className="usage-card-value">{formatCount(month.total_tokens)}</div>
          <div className="usage-card-sub">Token · 含今天的滚动 30 天</div>
          <div className="usage-card-track"><span style={{ width: `${month.total_tokens ? month.prompt_tokens / month.total_tokens * 100 : 0}%` }} /></div>
          <div className="usage-card-legend"><span><i className="usage-dot usage-dot-input" />输入 {shortCount(month.prompt_tokens)}</span><span><i className="usage-dot usage-dot-output" />输出 {shortCount(month.completion_tokens)}</span></div>
        </div>
        <div className="usage-card">
          <div className="usage-card-label"><Sparkles size={16} /> 活跃天数</div>
          <div className="usage-card-value">{activeDays}<small> / {range}</small></div>
          <div className="usage-card-sub">所选时段内有用量的日期</div>
          <div className="usage-card-mini">每天的使用节奏，一眼可见</div>
        </div>
      </div>

      <section className="usage-panel">
        <div className="usage-panel-head">
          <div><div className="usage-kicker">TOKEN ACTIVITY</div><h3>用量趋势</h3><p>每日输入与输出 token</p></div>
          <SegmentedControl label="图表时间范围" value={String(range)} options={[7, 30, 90].map(days => ({ value: String(days), label: `${days} 天` }))} onChange={value => setRange(Number(value) as 7 | 30 | 90)} />
        </div>
        <div className="usage-chart" role="img" aria-label={`最近 ${range} 天输入 ${formatCount(period.prompt_tokens)} token，输出 ${formatCount(period.completion_tokens)} token`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chart} margin={{ top: 14, right: 12, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="usageInput" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--aw-active-fg)" stopOpacity={0.32} /><stop offset="100%" stopColor="var(--aw-active-fg)" stopOpacity={0.01} /></linearGradient>
                <linearGradient id="usageOutput" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--aw-tertiary-fg)" stopOpacity={0.25} /><stop offset="100%" stopColor="var(--aw-tertiary-fg)" stopOpacity={0.01} /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--aw-border)" strokeDasharray="3 5" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'var(--aw-secondary-fg)', fontSize: 11 }} minTickGap={28} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--aw-secondary-fg)', fontSize: 11 }} tickFormatter={shortCount} />
              <Area type="monotone" dataKey="输入" stroke="var(--aw-active-fg)" fill="url(#usageInput)" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
              <Area type="monotone" dataKey="输出" stroke="var(--aw-tertiary-fg)" fill="url(#usageOutput)" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="usage-chart-footer"><span><i className="usage-dot usage-dot-input" /> 输入 {formatCount(period.prompt_tokens)}</span><span><i className="usage-dot usage-dot-output" /> 输出 {formatCount(period.completion_tokens)}</span><strong>合计 {formatCount(period.total_tokens)}</strong></div>
      </section>

      <section className="usage-panel usage-models">
        <div className="usage-panel-head"><div><div className="usage-kicker">MODEL BREAKDOWN</div><h3>模型明细</h3><p>最近 {range} 天 · 按总用量排序</p></div><Layers3 size={19} className="usage-panel-icon" /></div>
        {models.length ? <div className="usage-model-list">
          {models.map((item, index) => {
            const percent = period.total_tokens ? item.usage.total_tokens / period.total_tokens * 100 : 0
            const provider = providerNames.get(item.provider) || item.provider || '未知服务商'
            return <div className="usage-model-row" key={`${item.provider}\0${item.model}`}>
              <div className="usage-model-rank">{String(index + 1).padStart(2, '0')}</div>
              <div className="usage-model-main"><div className="usage-model-title"><strong>{item.model}</strong><span>{provider}</span></div><div className="usage-model-bar"><span style={{ width: `${percent}%` }} /></div></div>
              <div className="usage-model-value"><strong>{formatCount(item.usage.total_tokens)}</strong><span>{percent.toFixed(1)}%</span></div>
              <div className="usage-model-parts"><span><ArrowDownRight size={13} />{shortCount(item.usage.prompt_tokens)}</span><span><ArrowUpRight size={13} />{shortCount(item.usage.completion_tokens)}</span></div>
            </div>
          })}
        </div> : <div className="usage-empty">{loading ? '正在读取用量…' : '这段时间还没有 Token 用量。开始一次 AI 对话后，这里会自动显示。'}</div>}
      </section>
      <p className="usage-note">仅统计启用此功能后的模型调用；用量以模型返回的 Token 数据为准。已入账的用量在删除会话后仍会保留。</p>
    </div>
  )
}

export default UsageSection
