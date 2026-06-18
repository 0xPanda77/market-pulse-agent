// Phase D — the autonomous trigger. A scheduler (Vercel Cron, or any curl) hits
// this endpoint; there is no human prompt. It runs the watchlist sweep, persists
// every step as task events (so the UI can replay it), and returns a JSON summary.
//
// Security: if CRON_SECRET is set, the caller must send `Authorization: Bearer
// <CRON_SECRET>` (Vercel Cron does this automatically). Locally, with no secret
// set, it's open so you can curl it.

import { createTask, updateTaskStatus, insertEvent } from '@/lib/db-tasks'
import { runWatchlistSweep } from '@/lib/agents/sweep'

export const dynamic = 'force-dynamic'
export const maxDuration = 300 // a full sweep makes many LLM calls; needs headroom

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return true // local/dev convenience when no secret is configured
  return req.headers.get('authorization') === `Bearer ${secret}`
}

async function handle(req: Request): Promise<Response> {
  if (!authorized(req)) {
    return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), { status: 401 })
  }

  const taskId = await createTask('Autonomous watchlist sweep')
  const emit = async (type: string, payload: unknown) => {
    await insertEvent(taskId, type, payload)
  }

  try {
    await emit('task_status', { status: 'running' })
    const result = await runWatchlistSweep(emit, taskId)
    await emit('task_status', { status: 'done' })
    await updateTaskStatus(taskId, 'done')
    return Response.json({ ok: true, taskId, ...result })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('CRON run-firm error:', error)
    await emit('task_status', { status: 'error', error: message })
    await updateTaskStatus(taskId, 'error')
    return Response.json({ ok: false, taskId, error: message }, { status: 500 })
  }
}

// Vercel Cron sends GET; allow POST too for manual triggering.
export async function GET(req: Request): Promise<Response> {
  return handle(req)
}
export async function POST(req: Request): Promise<Response> {
  return handle(req)
}
