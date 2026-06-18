'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'

type Action = 'BUY' | 'SELL' | 'HOLD'

interface Decision {
  ticker: string
  action: Action
  conviction: string | null
  decidedAt: string
  trade: { status: string; side: string | null; qty: number | null; reason: string | null } | null
}

const ACTION_STYLE: Record<Action, string> = {
  BUY: 'text-accent',
  SELL: 'text-negative',
  HOLD: 'text-text-muted',
}

function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.round(hrs / 24)}d ago`
}

// Compact "latest autonomous call" strip for the dashboard hero.
export function LatestCall() {
  const [latest, setLatest] = useState<Decision | null | undefined>(undefined)

  useEffect(() => {
    fetch('/api/decisions?limit=1', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => setLatest(j.decisions?.[0] ?? null))
      .catch(() => setLatest(null))
  }, [])

  return (
    <Link
      href="/activity"
      className="group flex flex-wrap items-center gap-x-4 gap-y-2 rounded-sm border border-border bg-surface px-5 py-4 transition-colors hover:border-accent-dim"
    >
      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-text-faint">Latest call</span>
      {latest === undefined && <span className="font-mono text-xs text-text-faint">loading…</span>}
      {latest === null && (
        <span className="font-mono text-xs text-text-faint">no decisions yet — the cron runs weekday mornings</span>
      )}
      {latest && (
        <>
          <span className="font-display text-sm font-bold text-text">{latest.ticker}</span>
          <span className={`font-mono text-sm font-semibold ${ACTION_STYLE[latest.action]}`}>{latest.action}</span>
          {latest.conviction && (
            <span className="font-mono text-[11px] text-text-faint">{latest.conviction} conviction</span>
          )}
          <span className="font-mono text-[11px] text-text-faint">{ago(latest.decidedAt)}</span>
          {latest.trade && (
            <span className="font-mono text-[11px] text-text-muted">
              {latest.trade.status === 'submitted'
                ? `${latest.trade.side?.toUpperCase()} ${latest.trade.qty} placed`
                : latest.trade.status === 'dry_run'
                  ? `would ${latest.trade.side} ${latest.trade.qty}`
                  : 'no trade'}
            </span>
          )}
          <span className="ml-auto font-mono text-[11px] text-text-faint transition-colors group-hover:text-accent">
            view log →
          </span>
        </>
      )}
    </Link>
  )
}
