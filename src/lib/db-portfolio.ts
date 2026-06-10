import { getDb } from './db'

export interface Position {
  id: number
  ticker: string
  shares: number
  avgBuyPrice: number
  createdAt: string
}

export async function listPositions(): Promise<Position[]> {
  const { rows } = await getDb().query(
    `SELECT id, ticker, shares, avg_buy_price, created_at FROM positions ORDER BY ticker`
  )
  return rows.map(r => ({
    id: r.id,
    ticker: r.ticker,
    shares: Number(r.shares),
    avgBuyPrice: Number(r.avg_buy_price),
    createdAt: r.created_at,
  }))
}

export async function createPosition(input: {
  ticker: string
  shares: number
  avgBuyPrice: number
}): Promise<Position> {
  const { rows } = await getDb().query(
    `INSERT INTO positions (ticker, shares, avg_buy_price) VALUES ($1, $2, $3)
     RETURNING id, ticker, shares, avg_buy_price, created_at`,
    [input.ticker.toUpperCase(), input.shares, input.avgBuyPrice]
  )
  const r = rows[0]
  return {
    id: r.id,
    ticker: r.ticker,
    shares: Number(r.shares),
    avgBuyPrice: Number(r.avg_buy_price),
    createdAt: r.created_at,
  }
}

export async function updatePosition(
  id: number,
  input: { shares: number; avgBuyPrice: number }
): Promise<void> {
  await getDb().query(`UPDATE positions SET shares = $1, avg_buy_price = $2 WHERE id = $3`, [
    input.shares,
    input.avgBuyPrice,
    id,
  ])
}

export async function deletePosition(id: number): Promise<void> {
  await getDb().query(`DELETE FROM positions WHERE id = $1`, [id])
}

export interface WatchlistItem {
  id: number
  ticker: string
  notes: string | null
  priceTarget: number | null
  addedAt: string
}

export async function listWatchlist(): Promise<WatchlistItem[]> {
  const { rows } = await getDb().query(
    `SELECT id, ticker, notes, price_target, added_at FROM watchlist ORDER BY ticker`
  )
  return rows.map(r => ({
    id: r.id,
    ticker: r.ticker,
    notes: r.notes,
    priceTarget: r.price_target != null ? Number(r.price_target) : null,
    addedAt: r.added_at,
  }))
}

export async function createWatchlistItem(input: {
  ticker: string
  notes?: string | null
  priceTarget?: number | null
}): Promise<WatchlistItem> {
  const { rows } = await getDb().query(
    `INSERT INTO watchlist (ticker, notes, price_target) VALUES ($1, $2, $3)
     RETURNING id, ticker, notes, price_target, added_at`,
    [input.ticker.toUpperCase(), input.notes ?? null, input.priceTarget ?? null]
  )
  const r = rows[0]
  return {
    id: r.id,
    ticker: r.ticker,
    notes: r.notes,
    priceTarget: r.price_target != null ? Number(r.price_target) : null,
    addedAt: r.added_at,
  }
}

export async function updateWatchlistItem(
  id: number,
  input: { notes?: string | null; priceTarget?: number | null }
): Promise<void> {
  await getDb().query(`UPDATE watchlist SET notes = $1, price_target = $2 WHERE id = $3`, [
    input.notes ?? null,
    input.priceTarget ?? null,
    id,
  ])
}

export async function deleteWatchlistItem(id: number): Promise<void> {
  await getDb().query(`DELETE FROM watchlist WHERE id = $1`, [id])
}
