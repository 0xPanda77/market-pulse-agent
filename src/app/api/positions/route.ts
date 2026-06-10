import { listPositions, createPosition } from '@/lib/db-portfolio'

export async function GET() {
  const positions = await listPositions()
  return Response.json({ positions })
}

export async function POST(req: Request) {
  const body = await req.json()
  const { ticker, shares, avgBuyPrice } = body

  if (typeof ticker !== 'string' || !ticker.trim() || typeof shares !== 'number' || typeof avgBuyPrice !== 'number') {
    return Response.json({ error: 'ticker, shares, and avgBuyPrice are required' }, { status: 400 })
  }

  const position = await createPosition({ ticker, shares, avgBuyPrice })
  return Response.json({ position }, { status: 201 })
}
