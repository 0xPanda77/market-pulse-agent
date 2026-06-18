// Phase D unit test for the guarded executor (no LLM — synthetic decisions).
// Verifies every guard: HOLD/not-approved skip, dry-run sizing at the position
// cap, the per-day trade cap, and selling with no position. Uses a real ticker
// (AAPL) so the live-quote lookup works, and cleans up its trades after.
//
//   npm run test:exec

import path from 'node:path'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import { executeDecision } from '../src/lib/agents/execute'
import type { FirmDecision } from '../src/lib/agents/firm'
import { getTradeGuards, isAlpacaConfigured } from '../src/lib/trade-config'

const T = 'AAPL'
const noopEmit = async () => {}

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
  ok ? passed++ : failed++
}

function decision(over: Partial<FirmDecision>): FirmDecision {
  return {
    ticker: T,
    action: 'HOLD',
    approved: true,
    conviction: 'medium',
    decisionId: null,
    traderText: '',
    riskText: '',
    ...over,
  }
}

async function clearTrades() {
  await getDb().query('DELETE FROM trades WHERE ticker = $1', [T])
}

async function main() {
  console.log(`\n=== Phase D executor guard test (dry-run=${!isAlpacaConfigured()}) ===\n`)
  const guards = getTradeGuards()
  await clearTrades()

  // GUARD 1a — HOLD never trades
  const hold = await executeDecision(decision({ action: 'HOLD' }), noopEmit)
  check('HOLD → skipped', hold.status === 'skipped', hold.reason)

  // GUARD 1b — an un-approved BUY never trades
  const unapproved = await executeDecision(decision({ action: 'BUY', approved: false }), noopEmit)
  check('un-approved BUY → skipped', unapproved.status === 'skipped', unapproved.reason)

  await clearTrades()

  // GUARD 3 — selling with no position is a no-op
  const sellFlat = await executeDecision(decision({ action: 'SELL' }), noopEmit)
  check('SELL while flat → skipped', sellFlat.status === 'skipped' && /no position/.test(sellFlat.reason), sellFlat.reason)

  await clearTrades()

  // GUARD 3 — an approved BUY sizes to the position cap and dry-runs
  const buy = await executeDecision(decision({ action: 'BUY' }), noopEmit)
  check('approved BUY → dry_run', buy.status === 'dry_run', buy.reason)
  check('BUY sized > 0 shares', (buy.qty ?? 0) > 0, `${buy.qty} shares @ ~$${buy.price}`)
  if (buy.price && buy.qty) {
    const notional = buy.qty * buy.price
    const cap = 100_000 * guards.maxPositionPct
    check('BUY notional within position cap', notional <= cap, `$${notional.toFixed(0)} ≤ $${cap.toFixed(0)} cap`)
  }

  // GUARD 2 — per-day trade cap. We already have 1 dry_run; top up to the cap,
  // then the next one must be rejected.
  await clearTrades()
  let lastStatus = ''
  for (let i = 1; i <= guards.maxTradesPerDay + 1; i++) {
    const o = await executeDecision(decision({ action: 'BUY' }), noopEmit)
    lastStatus = o.status
    if (i <= guards.maxTradesPerDay) {
      check(`trade ${i}/${guards.maxTradesPerDay} allowed`, o.status === 'dry_run', o.status)
    } else {
      check(`trade ${i} blocked by daily cap`, o.status === 'rejected' && /daily trade cap/.test(o.reason), o.reason)
    }
  }
  check('cap actually rejected the extra trade', lastStatus === 'rejected')

  await clearTrades()
  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`)
  await getDb().end()
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => {
  console.error('test:exec threw:', e instanceof Error ? e.message : e)
  process.exit(1)
})
