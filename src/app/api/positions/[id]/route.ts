import { updatePosition, deletePosition } from '@/lib/db-portfolio'

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  const { shares, avgBuyPrice } = body

  if (typeof shares !== 'number' || typeof avgBuyPrice !== 'number') {
    return Response.json({ error: 'shares and avgBuyPrice are required' }, { status: 400 })
  }

  await updatePosition(Number(id), { shares, avgBuyPrice })
  return Response.json({ ok: true })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await deletePosition(Number(id))
  return Response.json({ ok: true })
}
