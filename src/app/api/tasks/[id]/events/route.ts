import { getEventsForTask } from '@/lib/db-tasks'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const taskId = Number(id)

  if (!Number.isInteger(taskId)) {
    return Response.json({ error: 'Invalid task id' }, { status: 400 })
  }

  const events = await getEventsForTask(taskId)
  return Response.json({ events })
}
