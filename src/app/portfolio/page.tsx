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
    return <div className="p-6 text-sm text-gray-500">Loading...</div>
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-10 p-6">
      <h1 className="text-xl font-semibold">Market Pulse — Portfolio</h1>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-gray-700">Positions</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-400">
              <th className="pb-2">Ticker</th>
              <th className="pb-2">Shares</th>
              <th className="pb-2">Avg Buy Price</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody>
            {positions.map(p => (
              <tr key={p.id} className="border-t border-gray-100">
                <td className="py-2 font-mono">{p.ticker}</td>
                <td className="py-2">
                  <input
                    type="number"
                    value={p.shares}
                    onChange={e =>
                      setPositions(prev =>
                        prev.map(x => (x.id === p.id ? { ...x, shares: Number(e.target.value) } : x))
                      )
                    }
                    className="w-24 rounded border border-gray-200 px-2 py-1"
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
                    className="w-24 rounded border border-gray-200 px-2 py-1"
                  />
                </td>
                <td className="py-2 text-right">
                  <button onClick={() => savePosition(p)} className="mr-2 text-xs text-blue-600 hover:underline">
                    Save
                  </button>
                  <button onClick={() => deletePosition(p.id)} className="text-xs text-red-600 hover:underline">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <form onSubmit={addPosition} className="flex gap-2">
          <input
            type="text"
            placeholder="Ticker"
            value={newPosition.ticker}
            onChange={e => setNewPosition(prev => ({ ...prev, ticker: e.target.value.toUpperCase() }))}
            className="w-24 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <input
            type="number"
            placeholder="Shares"
            value={newPosition.shares}
            onChange={e => setNewPosition(prev => ({ ...prev, shares: e.target.value }))}
            className="w-24 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <input
            type="number"
            placeholder="Avg buy price"
            value={newPosition.avgBuyPrice}
            onChange={e => setNewPosition(prev => ({ ...prev, avgBuyPrice: e.target.value }))}
            className="w-32 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white">
            Add
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-gray-700">Watchlist</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-400">
              <th className="pb-2">Ticker</th>
              <th className="pb-2">Notes</th>
              <th className="pb-2">Price Target</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody>
            {watchlist.map(w => (
              <tr key={w.id} className="border-t border-gray-100">
                <td className="py-2 font-mono">{w.ticker}</td>
                <td className="py-2">
                  <input
                    type="text"
                    value={w.notes ?? ''}
                    onChange={e =>
                      setWatchlist(prev =>
                        prev.map(x => (x.id === w.id ? { ...x, notes: e.target.value } : x))
                      )
                    }
                    className="w-full rounded border border-gray-200 px-2 py-1"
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
                    className="w-24 rounded border border-gray-200 px-2 py-1"
                  />
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  <button onClick={() => saveWatchlistItem(w)} className="mr-2 text-xs text-blue-600 hover:underline">
                    Save
                  </button>
                  <button onClick={() => deleteWatchlistItem(w.id)} className="text-xs text-red-600 hover:underline">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <form onSubmit={addWatchlistItem} className="flex gap-2">
          <input
            type="text"
            placeholder="Ticker"
            value={newWatchlist.ticker}
            onChange={e => setNewWatchlist(prev => ({ ...prev, ticker: e.target.value.toUpperCase() }))}
            className="w-24 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <input
            type="text"
            placeholder="Notes"
            value={newWatchlist.notes}
            onChange={e => setNewWatchlist(prev => ({ ...prev, notes: e.target.value }))}
            className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <input
            type="number"
            placeholder="Price target"
            value={newWatchlist.priceTarget}
            onChange={e => setNewWatchlist(prev => ({ ...prev, priceTarget: e.target.value }))}
            className="w-28 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white">
            Add
          </button>
        </form>
      </section>
    </div>
  )
}
