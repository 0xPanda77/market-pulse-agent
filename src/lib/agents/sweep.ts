// Phase D — the autonomous sweep. This is what a cron triggers INSTEAD of a
// human: for each configured ticker it runs the firm (decision) then the guarded
// executor (action), with a daily LLM-call budget so an unattended loop can never
// blow the free-tier quota. No human prompt, no human in the loop.

import { getTools } from '../tools'
import { runFirm, type Emit } from './firm'
import { executeDecision, type TradeOutcome } from './execute'
import { getTradeTickers, getTradeGuards } from '../trade-config'
import { getLlmUsage } from '../llm'
import { reviewDecisions } from '../data/decisions'

export interface SweepResult {
  tickers: string[]
  ran: Array<{ ticker: string; action: string; approved: boolean; trade: TradeOutcome }>
  llmCalls: number
  reviewed: number
  stoppedEarly: boolean
}

export async function runWatchlistSweep(emit: Emit, taskId?: number): Promise<SweepResult> {
  const tickers = getTradeTickers()
  const guards = getTradeGuards()
  await emit('sweep_start', { tickers, guards })

  const tools = getTools()
  const ran: SweepResult['ran'] = []
  let llmCalls = 0
  let stoppedEarly = false

  for (const ticker of tickers) {
    // Free-tier guard: stop before starting a ticker that would push us over the
    // day's LLM-call budget (each firm run is ~7-12 calls).
    if (llmCalls >= guards.dailyLlmCallBudget) {
      stoppedEarly = true
      await emit('sweep_throttled', { spent: llmCalls, budget: guards.dailyLlmCallBudget, skipped: ticker })
      break
    }

    const decision = await runFirm(ticker, tools, emit, taskId) // the brain (Phases A-C)
    llmCalls += getLlmUsage().calls // runFirm reset+counted this run; read before next run resets it
    const trade = await executeDecision(decision, emit) // the hands (guarded write)
    ran.push({ ticker, action: decision.action, approved: decision.approved, trade })
  }

  // Reflection (Phase C): refresh realized returns on past decisions so the next
  // run's memory recall reflects how earlier calls actually played out. Cheap
  // (no LLM — just quotes); never let it fail the sweep.
  const review = await reviewDecisions().catch(() => ({ reviewed: 0 }))
  await emit('review_done', { reviewed: review.reviewed })

  const result: SweepResult = { tickers, ran, llmCalls, reviewed: review.reviewed, stoppedEarly }
  await emit('sweep_done', { ...result, ran: ran.length })
  return result
}
