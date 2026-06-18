'use client'

import { useState } from 'react'
import { ActivityFeed } from '@/components/activity-feed'
import type { ActivityEvent } from '@/lib/events/types'

interface Run {
  id: string
  ticker: string
  events: ActivityEvent[]
}

const SUGGESTED = ['NVDA', 'AMD', 'MSFT', 'TSLA']

export default function FirmPage() {
  const [ticker, setTicker] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const [loading, setLoading] = useState(false)

  async function analyze(raw: string) {
    const t = raw.trim().toUpperCase()
    if (!t || loading) return

    const runId = crypto.randomUUID()
    setRuns(prev => [...prev, { id: runId, ticker: t, events: [] }])
    setTicker('')
    setLoading(true)

    try {
      const res = await fetch('/api/firm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker: t }),
      })
      if (!res.body) throw new Error('No response stream')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const chunks = buffer.split('\n\n')
        buffer = chunks.pop() ?? ''
        for (const chunk of chunks) {
          const line = chunk.trim()
          if (!line.startsWith('data: ')) continue
          const event = JSON.parse(line.slice('data: '.length)) as ActivityEvent
          setRuns(prev =>
            prev.map(run => (run.id === runId ? { ...run, events: [...run.events, event] } : run))
          )
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setRuns(prev =>
        prev.map(run =>
          run.id === runId
            ? {
                ...run,
                events: [
                  ...run.events,
                  { id: -1, taskId: -1, type: 'task_status', payload: { status: 'error', error: message }, createdAt: new Date().toISOString() },
                ],
              }
            : run
        )
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-6 pb-28">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
          Trading Firm
        </h1>
        <p className="font-mono text-xs text-text-faint">
          Enter a ticker — a team of agents (analysts → bull/bear debate → trader → risk gate) produces a recommendation.
        </p>
      </div>

      <div className="flex flex-col gap-6">
        {runs.length === 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-sm border border-dashed border-border px-4 py-10">
            <span className="font-mono text-sm text-text-faint">Try:</span>
            {SUGGESTED.map(s => (
              <button
                key={s}
                onClick={() => analyze(s)}
                className="rounded-sm border border-border bg-surface px-3 py-1 font-mono text-xs text-text-muted hover:border-accent hover:text-accent"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {runs.map(run => (
          <div key={run.id} className="fade-up flex flex-col gap-3 rounded-sm border border-border bg-surface p-4">
            <p className="font-mono text-sm text-text">
              <span className="text-accent">{'firm > '}</span>
              {run.ticker}
            </p>
            <ActivityFeed events={run.events} />
          </div>
        ))}
      </div>

      <form
        onSubmit={e => { e.preventDefault(); analyze(ticker) }}
        className="fixed inset-x-0 bottom-0 border-t border-border bg-bg/90 backdrop-blur supports-[backdrop-filter]:bg-bg/70"
      >
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-6 py-4">
          <span className="font-mono text-sm text-accent">{'>'}</span>
          <input
            type="text"
            value={ticker}
            onChange={e => setTicker(e.target.value)}
            placeholder="Ticker to analyze, e.g. NVDA"
            disabled={loading}
            className="flex-1 bg-transparent font-mono text-sm uppercase text-text placeholder:text-text-faint focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-sm border border-accent bg-accent-soft px-4 py-1.5 font-mono text-xs font-semibold uppercase tracking-[0.15em] text-accent transition-colors hover:bg-accent hover:text-bg disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? 'Convening...' : 'Convene'}
          </button>
        </div>
      </form>
    </div>
  )
}
