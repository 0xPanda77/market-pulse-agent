// Phase D — run the autonomous sweep locally (the same code the cron triggers),
// with a readable log of each firm decision + the guarded trade outcome. Uses the
// real LLM; stays in DRY-RUN until Alpaca keys are set, so it places no real order.
//
//   npm run run:sweep

import path from 'node:path'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import { runWatchlistSweep } from '../src/lib/agents/sweep'
import { isAlpacaConfigured, getTradeTickers, getTradeGuards } from '../src/lib/trade-config'

function line(s = '') {
  console.log(s)
}

async function main() {
  line('\n══════════════════════════════════════════════════════════')
  line('  AUTONOMOUS SWEEP (no human prompt — just like the cron)')
  line('══════════════════════════════════════════════════════════')
  line(`  mode:    ${isAlpacaConfigured() ? 'LIVE (Alpaca paper)' : 'DRY-RUN (no keys — logs would-be trades)'}`)
  line(`  tickers: ${getTradeTickers().join(', ')}`)
  line(`  guards:  ${JSON.stringify(getTradeGuards())}`)

  // Log the interesting events; keep the firm's internal chatter quiet-ish.
  const emit = async (type: string, payload: unknown) => {
    const p = payload as Record<string, unknown>
    if (type === 'agent_message' && (p.role === 'Trader' || p.role === 'Risk Manager' || p.role === 'Memory')) {
      line(`\n  [${p.role}] ${String(p.text).split('\n')[0]}`)
    } else if (type === 'trade') {
      line(`\n  🟢 TRADE → ${p.status?.toString().toUpperCase()}: ${p.reason}`)
    } else if (type === 'sweep_throttled') {
      line(`\n  ⛔ THROTTLED: spent ${p.spent}/${p.budget} LLM calls; skipped ${p.skipped}`)
    } else if (type === 'final_message') {
      line(`\n  🏁 ${String(p.text).split('\n')[0]}`)
    }
  }

  const result = await runWatchlistSweep(emit)

  line('\n──────────────────────────────────────────────────────────')
  line('  SWEEP SUMMARY')
  line('──────────────────────────────────────────────────────────')
  for (const r of result.ran) {
    line(`  ${r.ticker}: decision=${r.action} approved=${r.approved} → trade=${r.trade.status} (${r.trade.qty ?? '-'} sh)`)
  }
  line(`  total LLM calls: ${result.llmCalls}${result.stoppedEarly ? ' (stopped early on budget)' : ''}`)

  // Show today's trade log straight from the DB (the audit trail / daily-cap source).
  const { rows } = await getDb().query(
    `SELECT id, ticker, side, qty, price, status, reason FROM trades
      WHERE created_at >= date_trunc('day', now()) ORDER BY id DESC LIMIT 10`
  )
  line('\n  trades table (today):')
  console.table(rows)

  await getDb().end()
  process.exit(0)
}

main().catch(e => {
  console.error('run:sweep threw:', e instanceof Error ? e.stack : e)
  process.exit(1)
})
