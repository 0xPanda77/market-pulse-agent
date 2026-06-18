// Full-workflow trace of the multi-agent firm (Phases A + B + C) on one ticker.
// Seeds MOCK position + MOCK prior decision so every path is exercised, then logs
// EVERYTHING — each tool call + result, each LLM role's exact system+user prompt,
// each LLM response, the memory recall/record, and the final gated decision.
// Uses the real Groq LLM (so prompts/results are genuine) and cleans up after.
//
//   npm run trace:firm -- NVDA      (NVDA or AMD have ingested filings for Phase A)
//
// A copy of the trace is also written to results/trace-<ticker>-<ts>.md

import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import { getTools } from '../src/lib/tools'
import { runFirm } from '../src/lib/agents/firm'
import { setLlmTracer } from '../src/lib/llm'

const TICKER = (process.argv[2] ?? 'NVDA').toUpperCase()

// --- mock inputs ----------------------------------------------------------
const MOCK_SHARES = 50
const MOCK_AVG = 120 // we "own" 50 shares with a big unrealized gain
const PRIOR_PRICE = 217.5 // a prior BUY entered near a local high...
const PRIOR_RETURN = -4.6 // ...that is now down 4.6% (a losing call to reflect on)

// --- trace sink (console + file) ------------------------------------------
const lines: string[] = []
function log(s = ''): void {
  console.log(s)
  lines.push(s)
}
function section(title: string): void {
  log('\n' + '═'.repeat(84))
  log('  ' + title)
  log('═'.repeat(84))
}
function trunc(s: string, n = 3500): string {
  return s.length > n ? s.slice(0, n) + `\n  …[+${s.length - n} more chars]` : s
}
function indent(s: string, pad = '    '): string {
  return s.split('\n').map(l => pad + l).join('\n')
}

const db = getDb()

async function main() {
  section(`MARKET-PULSE FIRM — FULL WORKFLOW TRACE · ${TICKER}`)
  log(`Phases exercised:  A = RAG over filings · B = multi-agent firm · C = memory & reflection`)
  log(`LLM:               Groq (real calls) · Embeddings: local all-MiniLM-L6-v2`)

  // ---------------------------------------------------------------- STEP 0
  section('STEP 0 · SEED MOCK DATA (so every path is exercised)')

  // (a) mock position — read by getPortfolioPositionData() inside runFirm
  const origPositions = (
    await db.query('SELECT ticker, shares, avg_buy_price FROM positions WHERE ticker = $1', [TICKER])
  ).rows
  await db.query('DELETE FROM positions WHERE ticker = $1', [TICKER])
  await db.query(
    'INSERT INTO positions (ticker, shares, avg_buy_price) VALUES ($1, $2, $3)',
    [TICKER, MOCK_SHARES, MOCK_AVG]
  )
  log(`  • positions: holding ${MOCK_SHARES} ${TICKER} @ avg $${MOCK_AVG}`)
  log(`      └─ feeds the Trader/Risk "Account context" line (real data, not LLM-derived)`)

  // (b) mock prior decision — read by getRecentDecisions() for Phase C recall
  const maxIdBefore = Number((await db.query('SELECT COALESCE(MAX(id),0) m FROM decisions')).rows[0].m)
  await db.query(
    `INSERT INTO decisions (ticker, action, approved, conviction, price_at, rationale, realized_return, reviewed_at, decided_at)
     VALUES ($1, 'BUY', true, 'high', $2, $3, $4, now(), now() - interval '7 days')`,
    [TICKER, PRIOR_PRICE, `Prior thesis: strong AI/datacenter demand; entered near a local high.`, PRIOR_RETURN]
  )
  log(`  • decisions: a PRIOR BUY @ $${PRIOR_PRICE} (high conviction) made 7 days ago, now ${PRIOR_RETURN}% (a losing call)`)
  log(`      └─ feeds the Phase C memory-recall block injected into the Trader & Risk prompts`)

  // ---------------------------------------------------------------- TRACER
  // Capture the exact SYSTEM + USER prompt sent to each LLM role. (The matching
  // response is printed from the emit stream below, AFTER that role's tool calls,
  // so the trace reads in natural order: prompt → tools → response.)
  setLlmTracer(e => {
    if (e.kind === 'llm_request') {
      section(`🧠 LLM REQUEST → ${e.label}`)
      log('  ── SYSTEM ──')
      log(indent(trunc(e.system)))
      log('\n  ── USER PROMPT ──')
      log(indent(trunc(e.prompt)))
    }
  })

  // --------------------------------------------------------------- EMITTER
  // runFirm streams every step here. We log tools, memory cards, role responses,
  // thinking labels, usage, and the final decision.
  const emit = async (type: string, payload: unknown): Promise<void> => {
    const p = payload as Record<string, unknown>
    switch (type) {
      case 'llm_thinking':
        log(`\n  ▸ ${p.label}`)
        break
      case 'tool_call':
        log(`\n    🔧 TOOL CALL  ${p.tool}(${JSON.stringify(p.args)})`)
        break
      case 'tool_result':
        log(`    📦 TOOL RESULT  ${p.tool} → ${p.summary}`)
        if (p.raw != null) {
          const raw = typeof p.raw === 'string' ? p.raw : JSON.stringify(p.raw)
          log(indent(trunc(raw, 700), '          '))
        }
        break
      case 'agent_message':
        if (p.role === 'Memory') {
          section(`🧾 MEMORY  (Phase C)`)
          log(indent(String(p.text)))
        } else {
          // The LLM response for this role (printed after its tool calls).
          section(`💬 LLM RESPONSE ← ${p.role}`)
          log(indent(trunc(String(p.text))))
        }
        break
      case 'llm_usage':
        section('📊 FREE-TIER LLM USAGE (this run)')
        log(`  calls=${p.calls}  retries=${p.retries}`)
        break
      case 'final_message':
        section('🏁 FINAL GATED DECISION')
        log(indent(String(p.text)))
        break
      default:
        break
    }
  }

  // ------------------------------------------------------------------- RUN
  section(`RUNNING runFirm("${TICKER}", tools, emit)`)
  log('  Pipeline: 3 analysts → bull/bear debate → memory recall → trader → risk gate → record\n')

  const tools = getTools()
  log(`  Loaded ${Object.keys(tools).length} in-process tools: ${Object.keys(tools).join(', ')}`)

  const decision = await runFirm(TICKER, tools, emit)

  section('RETURNED FirmDecision OBJECT')
  log(indent(JSON.stringify(decision, null, 2)))

  const newRows = (
    await db.query(
      'SELECT id, ticker, action, approved, conviction, price_at FROM decisions WHERE id > $1 ORDER BY id',
      [maxIdBefore]
    )
  ).rows
  section('NEW ROW WRITTEN TO decisions TABLE (Phase C record)')
  log(indent(JSON.stringify(newRows, null, 2)))

  // --------------------------------------------------------------- CLEANUP
  setLlmTracer(null)
  await db.query('DELETE FROM decisions WHERE id > $1', [maxIdBefore]) // mock prior + this run's row
  await db.query('DELETE FROM positions WHERE ticker = $1', [TICKER])
  for (const pos of origPositions) {
    await db.query('INSERT INTO positions (ticker, shares, avg_buy_price) VALUES ($1, $2, $3)', [
      pos.ticker, pos.shares, pos.avg_buy_price,
    ])
  }
  section('CLEANUP')
  log('  Removed seeded mock position + mock/new decision rows; restored original positions.')

  // ----------------------------------------------------------------- FILE
  const outDir = path.join(__dirname, '../results')
  fs.mkdirSync(outDir, { recursive: true })
  const outFile = path.join(outDir, `trace-${TICKER}-${Date.now()}.md`)
  fs.writeFileSync(outFile, `# Firm workflow trace — ${TICKER}\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`)
  console.log(`\n📄 Full trace written to: ${outFile}`)

  await db.end()
  process.exit(0)
}

main().catch(async e => {
  console.error('\ntrace:firm threw:', e instanceof Error ? e.stack : e)
  try { await db.end() } catch {}
  process.exit(1)
})
