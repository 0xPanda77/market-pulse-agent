// Phase D — the guarded write-action. Turns a firm DECISION into a (paper) TRADE.
//
// This is the ONLY place that can place an order, and it is deliberately
// deterministic: the LLM decides direction (BUY/SELL/HOLD), but the *size* and
// every *guard* are computed in code (per the project's determinism rule). It
// never executes unless the risk manager approved, and it caps position size and
// trades-per-day. With no Alpaca keys it runs DRY-RUN: it does all the sizing and
// guard checks, then logs a would-be trade instead of submitting one.

import type { Emit, FirmDecision } from './firm'
import { getDb } from '../db'
import { getStockQuoteData } from '../data/stock-quote'
import { getAccount, getPosition, submitMarketOrder } from '../data/alpaca'
import { getTradeGuards, isAlpacaConfigured } from '../trade-config'

export type TradeStatus = 'dry_run' | 'submitted' | 'skipped' | 'rejected'

export interface TradeOutcome {
  ticker: string
  side: 'buy' | 'sell' | null
  qty: number | null
  price: number | null
  status: TradeStatus
  reason: string
  orderId: string | null
}

async function recordTrade(o: TradeOutcome, decisionId: number | null): Promise<number> {
  const { rows } = await getDb().query<{ id: number }>(
    `INSERT INTO trades (ticker, side, qty, price, status, reason, order_id, decision_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [o.ticker, o.side, o.qty, o.price, o.status, o.reason, o.orderId, decisionId]
  )
  return rows[0].id
}

async function tradesToday(ticker: string): Promise<number> {
  const { rows } = await getDb().query<{ n: string }>(
    `SELECT count(*) n FROM trades
      WHERE ticker = $1
        AND created_at >= date_trunc('day', now())
        AND status IN ('dry_run', 'submitted')`,
    [ticker]
  )
  return Number(rows[0].n)
}

// Execute (or guard-block) the firm's decision. Always records a trades row and
// emits a 'trade' event describing what happened, then returns the outcome.
export async function executeDecision(decision: FirmDecision, emit: Emit): Promise<TradeOutcome> {
  const ticker = decision.ticker.toUpperCase()
  const guards = getTradeGuards()
  const decisionId = decision.decisionId ?? null

  const finish = async (o: TradeOutcome): Promise<TradeOutcome> => {
    await recordTrade(o, decisionId)
    await emit('trade', o as unknown as Record<string, unknown>)
    return o
  }

  // GUARD 1 — only act on an APPROVED buy/sell. HOLD or a rejected call = no trade.
  if (decision.action === 'HOLD') {
    return finish({ ticker, side: null, qty: null, price: null, status: 'skipped', reason: 'decision is HOLD', orderId: null })
  }
  if (!decision.approved) {
    return finish({ ticker, side: null, qty: null, price: null, status: 'skipped', reason: 'not approved by risk manager', orderId: null })
  }
  const side: 'buy' | 'sell' = decision.action === 'BUY' ? 'buy' : 'sell'

  // GUARD 2 — max trades per ticker per day (dry-run counts too).
  const placedToday = await tradesToday(ticker)
  if (placedToday >= guards.maxTradesPerDay) {
    return finish({ ticker, side, qty: null, price: null, status: 'rejected', reason: `daily trade cap reached (${placedToday}/${guards.maxTradesPerDay})`, orderId: null })
  }

  // Deterministic inputs: live price + account equity + current holding.
  const price = (await getStockQuoteData(ticker)).price
  const account = await getAccount()
  const held = (await getPosition(ticker))?.qty ?? 0

  // GUARD 3 — position sizing capped at maxPositionPct of equity (computed in code).
  const maxShares = Math.floor((account.equity * guards.maxPositionPct) / price)
  let qty: number
  if (side === 'buy') {
    qty = Math.max(0, maxShares - held) // top up toward the cap, never beyond it
    if (qty <= 0) {
      return finish({ ticker, side, qty: 0, price, status: 'skipped', reason: `already at/above max position (${held} ≥ cap ${maxShares} shares)`, orderId: null })
    }
    // Don't exceed buying power.
    const affordable = Math.floor(account.buyingPower / price)
    if (affordable < qty) qty = affordable
    if (qty <= 0) {
      return finish({ ticker, side, qty: 0, price, status: 'skipped', reason: 'insufficient buying power', orderId: null })
    }
  } else {
    qty = held // sell the whole position
    if (qty <= 0) {
      return finish({ ticker, side, qty: 0, price, status: 'skipped', reason: 'no position to sell', orderId: null })
    }
  }

  // EXECUTE — dry-run logs a would-be order; configured submits to Alpaca paper.
  if (!isAlpacaConfigured()) {
    return finish({ ticker, side, qty, price, status: 'dry_run', reason: `DRY-RUN: would ${side} ${qty} ${ticker} @ ~$${price} (${(guards.maxPositionPct * 100).toFixed(0)}% cap = ${maxShares} sh)`, orderId: null })
  }
  try {
    const { orderId, status } = await submitMarketOrder({ symbol: ticker, qty, side })
    return finish({ ticker, side, qty, price, status: 'submitted', reason: `Alpaca order ${status}`, orderId })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return finish({ ticker, side, qty, price, status: 'rejected', reason: `Alpaca submit failed: ${msg.slice(0, 160)}`, orderId: null })
  }
}
