// Phase D — Alpaca paper connectivity + live BUY test.
//   npm run test:alpaca         → connectivity only (read-only: account + positions)
//   npm run test:alpaca -- buy  → also place a real paper BUY for NVDA via the
//                                 guarded executor (sizing + guards + real order)

import path from 'node:path'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import { getAccount, getPositions, getPosition } from '../src/lib/data/alpaca'
import { executeDecision } from '../src/lib/agents/execute'
import type { FirmDecision } from '../src/lib/agents/firm'
import { isAlpacaConfigured, getTradeGuards } from '../src/lib/trade-config'

const DO_BUY = process.argv.includes('buy')
const TICKER = 'NVDA'

async function main() {
  console.log('\n=== Alpaca paper connectivity test ===\n')
  console.log('configured:', isAlpacaConfigured())
  if (!isAlpacaConfigured()) {
    console.error('No Alpaca keys found in env (ALPACA_KEY/ALPACA_SECRET). Aborting.')
    process.exit(1)
  }

  // 1) Read-only: prove the keys work.
  const account = await getAccount()
  console.log('\nAccount:')
  console.table([{ equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, dryRun: account.dryRun }])

  const positions = await getPositions()
  console.log('\nCurrent positions:')
  console.table(positions.length ? positions : [{ note: '(flat — no positions)' }])

  if (!DO_BUY) {
    console.log('\nConnectivity OK. Re-run with `-- buy` to place a paper BUY.\n')
    await getDb().end()
    process.exit(0)
  }

  // 2) Place a real paper BUY through the guarded executor (the same path the
  //    autonomous sweep uses). We hand it a synthetic APPROVED BUY decision so we
  //    don't have to wait for the LLM to decide BUY.
  console.log(`\n=== Placing a guarded paper BUY for ${TICKER} ===\n`)
  console.log('guards:', JSON.stringify(getTradeGuards()))

  const decision: FirmDecision = {
    ticker: TICKER,
    action: 'BUY',
    approved: true, // risk-approved (synthetic — this is an execution test)
    conviction: 'medium',
    decisionId: null,
    traderText: '(test)',
    riskText: '(test) DECISION: APPROVE | FINAL: BUY',
  }

  const emit = async (type: string, payload: unknown) => {
    if (type === 'trade') console.log('TRADE EVENT:', JSON.stringify(payload, null, 2))
  }

  const outcome = await executeDecision(decision, emit)
  console.log('\nOutcome:')
  console.table([outcome])

  if (outcome.status === 'submitted') {
    console.log(`\n✅ Order submitted to Alpaca (order ${outcome.orderId}, status in 'reason').`)
    console.log('   (A market order placed outside trading hours is queued and fills at the next open.)')
    // Re-read the position so you can see it once filled.
    const pos = await getPosition(TICKER)
    console.log('\nPosition now:')
    console.table(pos ? [pos] : [{ note: '(not filled yet — check again after market open)' }])
  } else {
    console.log(`\n⚠️ Not submitted — status=${outcome.status}: ${outcome.reason}`)
  }

  await getDb().end()
  process.exit(0)
}

main().catch(e => {
  console.error('test:alpaca threw:', e instanceof Error ? e.message : e)
  process.exit(1)
})
