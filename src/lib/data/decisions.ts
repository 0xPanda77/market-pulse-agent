// Phase C (Memory & reflection) — the firm's decision log + recall.
//
// Every firm run persists its final, risk-gated decision here (recordDecision).
// On the next run the firm recalls the ticker's own recent history plus any
// semantically-similar past setups across tickers (getRecentDecisions +
// searchSimilarDecisions) and feeds them to the trader/risk roles so it can
// reflect ("last time I bought NVDA on thin evidence it fell 6%"). A separate
// review job (reviewDecisions) backfills the realized return from a live quote.

import { getDb } from '../db'
import { embedQuery, toVectorLiteral } from '../embeddings'
import { getStockQuoteData } from './stock-quote'

export type Action = 'BUY' | 'SELL' | 'HOLD'

export interface DecisionRecord {
  id: number
  ticker: string
  action: Action
  approved: boolean
  conviction: string | null
  qty: number | null
  priceAt: number | null
  rationale: string
  decidedAt: string
  realizedReturn: number | null
  reviewedAt: string | null
}

export interface RecordDecisionInput {
  ticker: string
  action: Action
  approved: boolean
  conviction?: string | null
  qty?: number | null
  priceAt?: number | null
  rationale: string
  snapshot?: unknown
  taskId?: number | null // the run whose events are this decision's execution log
}

// Persist a decision. The rationale is embedded (best-effort) so it can be
// recalled semantically later; embedding failure must not block the trade log.
export async function recordDecision(input: RecordDecisionInput): Promise<number> {
  const ticker = input.ticker.toUpperCase()
  let embeddingLiteral: string | null = null
  try {
    const text = `${ticker} ${input.action}: ${input.rationale}`
    embeddingLiteral = toVectorLiteral(await embedQuery(text))
  } catch {
    embeddingLiteral = null // recall is a nice-to-have; never fail the log over it
  }

  const { rows } = await getDb().query<{ id: number }>(
    `INSERT INTO decisions
       (ticker, action, approved, conviction, qty, price_at, rationale, snapshot_json, embedding, task_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10)
     RETURNING id`,
    [
      ticker,
      input.action,
      input.approved,
      input.conviction ?? null,
      input.qty ?? null,
      input.priceAt ?? null,
      input.rationale,
      input.snapshot != null ? JSON.stringify(input.snapshot) : null,
      embeddingLiteral,
      input.taskId ?? null,
    ]
  )
  return rows[0].id
}

function mapRow(r: Record<string, unknown>): DecisionRecord {
  return {
    id: Number(r.id),
    ticker: String(r.ticker),
    action: r.action as Action,
    approved: Boolean(r.approved),
    conviction: (r.conviction as string | null) ?? null,
    qty: r.qty != null ? Number(r.qty) : null,
    priceAt: r.price_at != null ? Number(r.price_at) : null,
    rationale: String(r.rationale),
    decidedAt: new Date(r.decided_at as string).toISOString(),
    realizedReturn: r.realized_return != null ? Number(r.realized_return) : null,
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at as string).toISOString() : null,
  }
}

// A ticker's own recent decisions, newest first (Phase C step 2).
export async function getRecentDecisions(ticker: string, limit = 3): Promise<DecisionRecord[]> {
  const { rows } = await getDb().query(
    `SELECT * FROM decisions WHERE ticker = $1 ORDER BY decided_at DESC LIMIT $2`,
    [ticker.toUpperCase(), limit]
  )
  return rows.map(mapRow)
}

// Semantically-similar past setups across ALL tickers (Phase C step 3 — RAG-as-
// memory). Optionally exclude the current ticker so this surfaces analogies
// rather than duplicating getRecentDecisions. Skips rows without an embedding.
export async function searchSimilarDecisions(
  queryText: string,
  k = 3,
  excludeTicker?: string
): Promise<Array<DecisionRecord & { similarity: number }>> {
  let queryVec: string
  try {
    queryVec = toVectorLiteral(await embedQuery(queryText))
  } catch {
    return [] // no embedding => no semantic recall this run
  }

  const params: unknown[] = [queryVec]
  let filter = 'embedding IS NOT NULL'
  if (excludeTicker) {
    params.push(excludeTicker.toUpperCase())
    filter += ` AND ticker <> $${params.length}`
  }
  params.push(k)

  const { rows } = await getDb().query(
    `SELECT *, 1 - (embedding <=> $1::vector) AS similarity
       FROM decisions
      WHERE ${filter}
      ORDER BY embedding <=> $1::vector
      LIMIT $${params.length}`,
    params
  )
  return rows.map(r => ({ ...mapRow(r), similarity: Number(r.similarity) }))
}

// Render decisions as a compact memory block for prompt injection. Includes the
// realized outcome where known so the model can reflect on what worked.
export function formatPriorDecisions(decisions: DecisionRecord[]): string {
  if (decisions.length === 0) return 'No prior decisions on record for this ticker.'
  return decisions
    .map(d => {
      const when = d.decidedAt.slice(0, 10)
      const basis = d.priceAt != null ? ` @ $${d.priceAt}` : ''
      const conv = d.conviction ? `, ${d.conviction} conviction` : ''
      const gate = d.approved ? 'approved' : 'risk-adjusted'
      const outcome =
        d.realizedReturn != null
          ? ` → since then the price has moved ${d.realizedReturn > 0 ? '+' : ''}${d.realizedReturn}%`
          : ' → outcome not yet reviewed'
      const why = d.rationale.replace(/\s+/g, ' ').trim().slice(0, 180)
      return `- ${when}: ${d.action}${basis} (${gate}${conv})${outcome}. Reason: ${why}`
    })
    .join('\n')
}

export interface DecisionLogEntry {
  id: number
  ticker: string
  action: Action
  approved: boolean
  conviction: string | null
  priceAt: number | null
  realizedReturn: number | null
  decidedAt: string
  taskId: number | null
  // the resulting trade (if any), joined from the trades table
  trade: {
    status: string
    side: string | null
    qty: number | null
    reason: string | null
    orderId: string | null
  } | null
}

// The decision log for the dashboard: every firm decision newest-first, each with
// its resulting trade outcome and the task id whose events are its execution log.
export async function getDecisionLog(limit = 100): Promise<DecisionLogEntry[]> {
  const { rows } = await getDb().query(
    `SELECT d.id, d.ticker, d.action, d.approved, d.conviction, d.price_at,
            d.realized_return, d.decided_at, d.task_id,
            t.status AS trade_status, t.side AS trade_side, t.qty AS trade_qty,
            t.reason AS trade_reason, t.order_id AS trade_order_id
       FROM decisions d
       LEFT JOIN LATERAL (
         SELECT * FROM trades tr WHERE tr.decision_id = d.id ORDER BY tr.id DESC LIMIT 1
       ) t ON true
      ORDER BY d.decided_at DESC
      LIMIT $1`,
    [limit]
  )
  return rows.map(r => ({
    id: Number(r.id),
    ticker: String(r.ticker),
    action: r.action as Action,
    approved: Boolean(r.approved),
    conviction: (r.conviction as string | null) ?? null,
    priceAt: r.price_at != null ? Number(r.price_at) : null,
    realizedReturn: r.realized_return != null ? Number(r.realized_return) : null,
    decidedAt: new Date(r.decided_at as string).toISOString(),
    taskId: r.task_id != null ? Number(r.task_id) : null,
    trade: r.trade_status
      ? {
          status: String(r.trade_status),
          side: (r.trade_side as string | null) ?? null,
          qty: r.trade_qty != null ? Number(r.trade_qty) : null,
          reason: (r.trade_reason as string | null) ?? null,
          orderId: (r.trade_order_id as string | null) ?? null,
        }
      : null,
  }))
}

export interface ReviewResult {
  reviewed: number
  details: Array<{ id: number; ticker: string; action: Action; priceAt: number; priceNow: number; realizedReturn: number }>
}

// Backfill realized returns: for every decision that has a price basis, fetch a
// live quote and store the % move since the decision. Re-runs update in place
// (idempotent), so this can be a cron alongside the trading cron in Phase D.
export async function reviewDecisions(): Promise<ReviewResult> {
  const { rows } = await getDb().query(
    `SELECT id, ticker, action, price_at FROM decisions
      WHERE price_at IS NOT NULL ORDER BY decided_at DESC`
  )

  const details: ReviewResult['details'] = []
  const quoteCache = new Map<string, number>()

  for (const r of rows) {
    const ticker = String(r.ticker)
    const priceAt = Number(r.price_at)
    if (!(priceAt > 0)) continue
    try {
      const cached = quoteCache.get(ticker)
      const priceNow = cached ?? (await getStockQuoteData(ticker)).price
      if (cached === undefined) quoteCache.set(ticker, priceNow)
      const realizedReturn = Number((((priceNow - priceAt) / priceAt) * 100).toFixed(2))
      await getDb().query(
        `UPDATE decisions SET realized_return = $1, reviewed_at = now() WHERE id = $2`,
        [realizedReturn, r.id]
      )
      details.push({ id: Number(r.id), ticker, action: r.action as Action, priceAt, priceNow, realizedReturn })
    } catch {
      // a single bad quote shouldn't abort the whole review pass
    }
  }
  return { reviewed: details.length, details }
}
