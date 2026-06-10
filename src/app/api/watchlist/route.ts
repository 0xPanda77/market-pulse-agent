import { listWatchlist, createWatchlistItem } from '@/lib/db-portfolio'

export async function GET() {
  const watchlist = await listWatchlist()
  return Response.json({ watchlist })
}

export async function POST(req: Request) {
  const body = await req.json()
  const { ticker, notes, priceTarget } = body

  if (typeof ticker !== 'string' || !ticker.trim()) {
    return Response.json({ error: 'ticker is required' }, { status: 400 })
  }

  const item = await createWatchlistItem({
    ticker,
    notes: typeof notes === 'string' && notes.trim() ? notes : null,
    priceTarget: typeof priceTarget === 'number' ? priceTarget : null,
  })
  return Response.json({ item }, { status: 201 })
}
