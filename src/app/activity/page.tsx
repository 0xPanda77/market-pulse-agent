'use client'

import { useEffect, useMemo, useState } from 'react'
import { ActivityFeed } from '@/components/activity-feed'
import type { ActivityEvent } from '@/lib/events/types'

type Action = 'BUY' | 'SELL' | 'HOLD'

interface Trade {
  status: string
  side: string | null
  qty: number | null
  reason: string | null
  orderId: string | null
}

interface Decision {
  id: number
  ticker: string
  action: Action
  approved: boolean
  conviction: string | null
  priceAt: number | null
  realizedReturn: number | null
  decidedAt: string
  taskId: number | null
  trade: Trade | null
}

const ACTION_STYLE: Record<Action, string> = {
  BUY: 'border-accent-dim bg-accent-soft text-accent',
  SELL: 'border-negative/40 bg-negative/10 text-negative',
  HOLD: 'border-border-strong bg-surface-2 text-text-muted',
}

function dayLabel(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

function tradeChip(trade: Trade | null): { label: string; cls: string } | null {
  if (!trade) return null
  const side = trade.side?.toUpperCase() ?? ''
  const qty = trade.qty ?? 0
  switch (trade.status) {
    case 'submitted':
      return { label: `${side} ${qty} → order placed`, cls: 'text-accent' }
    case 'dry_run':
      return { label: `would ${side.toLowerCase()} ${qty} (dry-run)`, cls: 'text-warning' }
    case 'rejected':
      return { label: `rejected — ${trade.reason ?? ''}`, cls: 'text-negative' }
    case 'skipped':
    default:
      return { label: `no trade — ${trade.reason ?? trade.status}`, cls: 'text-text-faint' }
  }
}

function ReturnTag({ value }: { value: number | null }) {
  if (value == null) return <span className="font-mono text-[11px] text-text-faint">unreviewed</span>
  const cls = value > 0 ? 'text-positive' : value < 0 ? 'text-negative' : 'text-text-muted'
  return (
    <span className={`font-mono text-[11px] ${cls}`}>
      {value > 0 ? '+' : ''}
      {value}% since
    </span>
  )
}

function DecisionRow({ d }: { d: Decision }) {
  const [open, setOpen] = useState(false)
  const [events, setEvents] = useState<ActivityEvent[] | null>(null)
  const [loading, setLoading] = useState(false)
  const chip = tradeChip(d.trade)

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && events === null && d.taskId != null) {
      setLoading(true)
      try {
        const res = await fetch(`/api/tasks/${d.taskId}/events`)
        const json = await res.json()
        setEvents(json.events ?? [])
      } catch {
        setEvents([])
      } finally {
        setLoading(false)
      }
    }
  }

  return (
    <div className="rounded-sm border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <span className="font-mono text-xs text-text-faint">{timeLabel(d.decidedAt)}</span>
        <span className="font-display text-sm font-bold text-text">{d.ticker}</span>
        <span
          className={`rounded-sm border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] ${ACTION_STYLE[d.action]}`}
        >
          {d.action}
        </span>
        {d.conviction && (
          <span className="font-mono text-[11px] text-text-faint">{d.conviction} conviction</span>
        )}
        {!d.approved && (
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-warning">risk-adjusted</span>
        )}
        {d.priceAt != null && <span className="font-mono text-[11px] text-text-muted">@ ${d.priceAt}</span>}
        <ReturnTag value={d.realizedReturn} />

        <div className="ml-auto flex items-center gap-3">
          {chip && <span className={`font-mono text-[11px] ${chip.cls}`}>{chip.label}</span>}
          {d.taskId != null ? (
            <button
              type="button"
              onClick={toggle}
              className="rounded-sm border border-border-strong px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.15em] text-text-muted transition-colors hover:border-accent hover:text-accent"
            >
              {open ? '▲ hide log' : '▼ execution log'}
            </button>
          ) : (
            <span className="font-mono text-[10px] text-text-faint">no log</span>
          )}
        </div>
      </div>

      {open && (
        <div className="border-t border-border bg-bg/40 px-4 py-4">
          {loading && <p className="font-mono text-xs text-text-faint">loading execution log…</p>}
          {!loading && events && events.length > 0 && <ActivityFeed events={events} />}
          {!loading && events && events.length === 0 && (
            <p className="font-mono text-xs text-text-faint">No events recorded for this run.</p>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="flex flex-col gap-1 bg-surface px-5 py-4">
      <span className="font-mono text-xs uppercase tracking-[0.15em] text-text-faint">{label}</span>
      <span className={`font-display text-xl font-bold ${accent ?? 'text-text'}`}>{value}</span>
    </div>
  )
}

const FILTERS: Array<'ALL' | Action> = ['ALL', 'BUY', 'SELL', 'HOLD']

export default function ActivityPage() {
  const [decisions, setDecisions] = useState<Decision[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'ALL' | Action>('ALL')

  async function load() {
    try {
      const res = await fetch('/api/decisions', { cache: 'no-store' })
      const json = await res.json()
      setDecisions(json.decisions ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed to load')
    }
  }

  useEffect(() => {
    load()
  }, [])

  const stats = useMemo(() => {
    const d = decisions ?? []
    const count = (a: Action) => d.filter(x => x.action === a).length
    const trades = d.filter(x => x.trade && (x.trade.status === 'submitted' || x.trade.status === 'dry_run')).length
    return { total: d.length, buy: count('BUY'), sell: count('SELL'), hold: count('HOLD'), trades }
  }, [decisions])

  const groups = useMemo(() => {
    const filtered = (decisions ?? []).filter(d => filter === 'ALL' || d.action === filter)
    const map = new Map<string, Decision[]>()
    for (const d of filtered) {
      const day = dayLabel(d.decidedAt)
      if (!map.has(day)) map.set(day, [])
      map.get(day)!.push(d)
    }
    return [...map.entries()]
  }, [decisions, filter])

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-12">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-[0.3em] text-text-muted">
          <span className="status-dot" />
          Autonomous decision log
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-text">
          What the firm decided, and why.
        </h1>
        <p className="max-w-xl font-mono text-xs leading-relaxed text-text-faint">
          Every run the cron triggers lands here — the BUY / SELL / HOLD call, the resulting paper
          trade (guarded), and the full LLM execution log behind each decision.
        </p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-5">
        <Stat label="Decisions" value={String(stats.total)} />
        <Stat label="Buy" value={String(stats.buy)} accent="text-accent" />
        <Stat label="Sell" value={String(stats.sell)} accent="text-negative" />
        <Stat label="Hold" value={String(stats.hold)} accent="text-text-muted" />
        <Stat label="Trades" value={String(stats.trades)} accent="text-accent" />
      </div>

      {/* Filter */}
      <div className="flex items-center gap-1 font-mono text-xs">
        {FILTERS.map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-sm px-3 py-1.5 uppercase tracking-[0.15em] transition-colors ${
              filter === f ? 'bg-accent-soft text-accent' : 'text-text-faint hover:text-text'
            }`}
          >
            {f}
          </button>
        ))}
        <button
          onClick={load}
          className="ml-auto rounded-sm border border-border-strong px-3 py-1.5 uppercase tracking-[0.15em] text-text-muted transition-colors hover:border-accent hover:text-accent"
        >
          ↻ refresh
        </button>
      </div>

      {/* Log */}
      {error && <p className="font-mono text-xs text-negative">Error: {error}</p>}
      {decisions === null && !error && (
        <p className="font-mono text-xs text-text-faint">loading decision log…</p>
      )}
      {decisions && groups.length === 0 && (
        <div className="rounded-sm border border-dashed border-border px-4 py-12 text-center font-mono text-xs text-text-faint">
          No decisions yet. The cron runs on weekday mornings — or trigger a run from the Firm page.
        </div>
      )}

      <div className="flex flex-col gap-6">
        {groups.map(([day, items]) => (
          <div key={day} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between border-b border-border pb-2">
              <span className="font-mono text-xs uppercase tracking-[0.2em] text-text-muted">{day}</span>
              <span className="font-mono text-[10px] text-text-faint">{items.length} decision(s)</span>
            </div>
            {items.map(d => (
              <DecisionRow key={d.id} d={d} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
