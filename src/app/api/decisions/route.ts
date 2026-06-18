import { getDecisionLog } from '@/lib/data/decisions'

export const dynamic = 'force-dynamic'

// The decision log for the dashboard: every firm decision (newest first) with its
// resulting trade and the task id whose events are its LLM execution log.
export async function GET(req: Request) {
  const limit = Number(new URL(req.url).searchParams.get('limit') ?? 100)
  const decisions = await getDecisionLog(Number.isFinite(limit) ? Math.min(limit, 500) : 100)
  return Response.json({ decisions })
}
