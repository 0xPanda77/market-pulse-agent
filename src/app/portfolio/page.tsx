'use client'

import { useEffect, useState } from 'react'
import type { Position, WatchlistItem } from '@/lib/db-portfolio'

export default function PortfolioPage() {
  const [positions, setPositions] = useState<Position[]>([])
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [loading, setLoading] = useState(true)

  const [newPosition, setNewPosition] = useState({ ticker: '', shares: '', avgBuyPrice: '' })
  const [newWatchlist, setNewWatchlist] = useState({ ticker: '', notes: '', priceTarget: '' })

  useEffect(() => {
    Promise.all([
      fetch('/api/positions').then(r => r.json()),
      fetch('/api/watchlist').then(r => r.json()),
    ]).then(([positionsRes, watchlistRes]) => {
      setPositions(positionsRes.positions)
      setWatchlist(watchlistRes.watchlist)
      setLoading(false)
    })
  }, [])

  async function addPosition(e: React.FormEvent) {
    e.preventDefault()
    const { ticker, shares, avgBuyPrice } = newPosition
    if (!ticker.trim() || !shares || !avgBuyPrice) return

    const res = await fetch('/api/positions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker, shares: Number(shares), avgBuyPrice: Number(avgBuyPrice) }),
    })
    const { position } = await res.json()
    setPositions(prev => [...prev, position])
    setNewPosition({ ticker: '', shares: '', avgBuyPrice: '' })
  }

  async function savePosition(p: Position) {
    await fetch(`/api/positions/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shares: p.shares, avgBuyPrice: p.avgBuyPrice }),
    })
  }

  async function deletePosition(id: number) {
    await fetch(`/api/positions/${id}`, { method: 'DELETE' })
    setPositions(prev => prev.filter(p => p.id !== id))
  }

  async function addWatchlistItem(e: React.FormEvent) {
    e.preventDefault()
    const { ticker, notes, priceTarget } = newWatchlist
    if (!ticker.trim()) return

    const res = await fetch('/api/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker,
        notes: notes || undefined,
        priceTarget: priceTarget ? Number(priceTarget) : undefined,
      }),
    })
    const { item } = await res.json()
    setWatchlist(prev => [...prev, item])
    setNewWatchlist({ ticker: '', notes: '', priceTarget: '' })
  }

  async function saveWatchlistItem(w: WatchlistItem) {
    await fetch(`/api/watchlist/${w.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: w.notes, priceTarget: w.priceTarget }),
    })
  }

  async function deleteWatchlistItem(id: number) {
    await fetch(`/api/watchlist/${id}`, { method: 'DELETE' })
    setWatchlist(prev => prev.filter(w => w.id !== id))
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl p-6 font-mono text-sm text-text-faint">
        <span className="caret text-accent">▌</span> Loading portfolio...
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-12 p-6 pb-16">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
          Portfolio
        </h1>
        <p className="font-mono text-xs text-text-faint">
          Positions and watchlist used by the research agent.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between border-b border-border pb-2">
          <h2 className="font-display text-xs font-bold uppercase tracking-[0.2em] text-text">
            Positions
          </h2>
          <span className="font-mono text-[10px] text-text-faint">{positions.length} held</span>
        </div>
        <table className="w-full font-mono text-sm">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-[0.15em] text-text-faint">
              <th className="pb-2 font-normal">Ticker</th>
              <th className="pb-2 font-normal">Shares</th>
              <th className="pb-2 font-normal">Avg Buy Price</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody>
            {positions.map(p => (
              <tr key={p.id} className="border-t border-border">
                <td className="py-2 font-bold text-accent">{p.ticker}</td>
                <td className="py-2">
                  <input
                    type="number"
                    value={p.shares}
                    onChange={e =>
                      setPositions(prev =>
                        prev.map(x => (x.id === p.id ? { ...x, shares: Number(e.target.value) } : x))
                      )
                    }
                    className="w-24 rounded-sm border border-border bg-surface px-2 py-1 text-text focus:border-accent focus:outline-none"
                  />
                </td>
                <td className="py-2">
                  <input
                    type="number"
                    value={p.avgBuyPrice}
                    onChange={e =>
                      setPositions(prev =>
                        prev.map(x => (x.id === p.id ? { ...x, avgBuyPrice: Number(e.target.value) } : x))
                      )
                    }
                    className="w-24 rounded-sm border border-border bg-surface px-2 py-1 text-text focus:border-accent focus:outline-none"
                  />
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  <button onClick={() => savePosition(p)} className="mr-3 text-xs uppercase tracking-wider text-accent hover:underline">
                    Save
                  </button>
                  <button onClick={() => deletePosition(p.id)} className="text-xs uppercase tracking-wider text-negative hover:underline">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <form onSubmit={addPosition} className="flex flex-wrap gap-2 border-t border-dashed border-border pt-3">
          <input
            type="text"
            placeholder="Ticker"
            value={newPosition.ticker}
            onChange={e => setNewPosition(prev => ({ ...prev, ticker: e.target.value.toUpperCase() }))}
            className="w-24 rounded-sm border border-border bg-surface px-2 py-1 font-mono text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />
          <input
            type="number"
            placeholder="Shares"
            value={newPosition.shares}
            onChange={e => setNewPosition(prev => ({ ...prev, shares: e.target.value }))}
            className="w-24 rounded-sm border border-border bg-surface px-2 py-1 font-mono text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />
          <input
            type="number"
            placeholder="Avg buy price"
            value={newPosition.avgBuyPrice}
            onChange={e => setNewPosition(prev => ({ ...prev, avgBuyPrice: e.target.value }))}
            className="w-32 rounded-sm border border-border bg-surface px-2 py-1 font-mono text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />
          <button type="submit" className="rounded-sm border border-accent bg-accent-soft px-3 py-1 font-mono text-xs font-semibold uppercase tracking-[0.15em] text-accent transition-colors hover:bg-accent hover:text-bg">
            + Add
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between border-b border-border pb-2">
          <h2 className="font-display text-xs font-bold uppercase tracking-[0.2em] text-text">
            Watchlist
          </h2>
          <span className="font-mono text-[10px] text-text-faint">{watchlist.length} tracked</span>
        </div>
        <table className="w-full font-mono text-sm">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-[0.15em] text-text-faint">
              <th className="pb-2 font-normal">Ticker</th>
              <th className="pb-2 font-normal">Notes</th>
              <th className="pb-2 font-normal">Price Target</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody>
            {watchlist.map(w => (
              <tr key={w.id} className="border-t border-border">
                <td className="py-2 font-bold text-accent">{w.ticker}</td>
                <td className="py-2">
                  <input
                    type="text"
                    value={w.notes ?? ''}
                    onChange={e =>
                      setWatchlist(prev =>
                        prev.map(x => (x.id === w.id ? { ...x, notes: e.target.value } : x))
                      )
                    }
                    className="w-full rounded-sm border border-border bg-surface px-2 py-1 text-text focus:border-accent focus:outline-none"
                  />
                </td>
                <td className="py-2">
                  <input
                    type="number"
                    value={w.priceTarget ?? ''}
                    onChange={e =>
                      setWatchlist(prev =>
                        prev.map(x =>
                          x.id === w.id
                            ? { ...x, priceTarget: e.target.value ? Number(e.target.value) : null }
                            : x
                        )
                      )
                    }
                    className="w-24 rounded-sm border border-border bg-surface px-2 py-1 text-text focus:border-accent focus:outline-none"
                  />
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  <button onClick={() => saveWatchlistItem(w)} className="mr-3 text-xs uppercase tracking-wider text-accent hover:underline">
                    Save
                  </button>
                  <button onClick={() => deleteWatchlistItem(w.id)} className="text-xs uppercase tracking-wider text-negative hover:underline">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <form onSubmit={addWatchlistItem} className="flex flex-wrap gap-2 border-t border-dashed border-border pt-3">
          <input
            type="text"
            placeholder="Ticker"
            value={newWatchlist.ticker}
            onChange={e => setNewWatchlist(prev => ({ ...prev, ticker: e.target.value.toUpperCase() }))}
            className="w-24 rounded-sm border border-border bg-surface px-2 py-1 font-mono text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />
          <input
            type="text"
            placeholder="Notes"
            value={newWatchlist.notes}
            onChange={e => setNewWatchlist(prev => ({ ...prev, notes: e.target.value }))}
            className="flex-1 rounded-sm border border-border bg-surface px-2 py-1 font-mono text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />
          <input
            type="number"
            placeholder="Price target"
            value={newWatchlist.priceTarget}
            onChange={e => setNewWatchlist(prev => ({ ...prev, priceTarget: e.target.value }))}
            className="w-28 rounded-sm border border-border bg-surface px-2 py-1 font-mono text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />
          <button type="submit" className="rounded-sm border border-accent bg-accent-soft px-3 py-1 font-mono text-xs font-semibold uppercase tracking-[0.15em] text-accent transition-colors hover:bg-accent hover:text-bg">
            + Add
          </button>
        </form>
      </section>
    </div>
  )
}
