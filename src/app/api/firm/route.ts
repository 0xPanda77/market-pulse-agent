import { getTools } from '@/lib/tools'
import { createTask, updateTaskStatus, insertEvent } from '@/lib/db-tasks'
import { runFirm } from '@/lib/agents/firm'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : JSON.stringify(error)
}

export async function POST(req: Request) {
  const { ticker: rawTicker } = await req.json()
  const ticker = String(rawTicker ?? '').trim().toUpperCase().replace(/[^A-Z.]/g, '')
  if (!ticker) {
    return new Response(JSON.stringify({ error: 'ticker required' }), { status: 400 })
  }

  const taskId = await createTask(`Firm analysis: ${ticker}`)
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = async (type: string, payload: unknown) => {
        const event = await insertEvent(taskId, type, payload)
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              id: event.id,
              taskId: event.taskId,
              type: event.type,
              payload: event.payload,
              createdAt: event.createdAt,
            })}\n\n`
          )
        )
      }

      try {
        await send('task_status', { status: 'running' })
        const tools = getTools()
        await runFirm(ticker, tools, send, taskId)
        await send('task_status', { status: 'done' })
        await updateTaskStatus(taskId, 'done')
      } catch (error) {
        console.error('FIRM route error:', error)
        await send('task_status', { status: 'error', error: errorMessage(error) })
        await updateTaskStatus(taskId, 'error')
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Task-Id': String(taskId),
    },
  })
}
