import { updateWatchlistItem, deleteWatchlistItem } from '@/lib/db-portfolio'

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  const { notes, priceTarget } = body

  await updateWatchlistItem(Number(id), {
    notes: typeof notes === 'string' && notes.trim() ? notes : null,
    priceTarget: typeof priceTarget === 'number' ? priceTarget : null,
  })
  return Response.json({ ok: true })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await deleteWatchlistItem(Number(id))
  return Response.json({ ok: true })
}
