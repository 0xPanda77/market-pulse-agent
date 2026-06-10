import { getDb } from '../db'

export async function getPortfolioPositionData(ticker: string) {
  const { rows } = await getDb().query(
    'SELECT ticker, shares, avg_buy_price, created_at FROM positions WHERE ticker = $1',
    [ticker.toUpperCase()]
  )

  if (rows.length === 0) {
    return { ticker: ticker.toUpperCase(), held: false }
  }

  const p = rows[0]
  return {
    ticker: p.ticker,
    held: true,
    shares: Number(p.shares),
    avgBuyPrice: Number(p.avg_buy_price),
  }
}

export async function getWatchlistData() {
  const { rows } = await getDb().query(
    'SELECT ticker, notes, price_target FROM watchlist ORDER BY added_at'
  )

  return rows.map(r => ({
    ticker: r.ticker,
    notes: r.notes,
    priceTarget: r.price_target != null ? Number(r.price_target) : null,
  }))
}
