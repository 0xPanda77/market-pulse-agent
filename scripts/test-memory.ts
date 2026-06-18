// Phase C smoke test: verifies the decision-memory pipeline end-to-end
// (record -> embed -> recall recent -> semantic recall -> format -> review),
// without making any LLM/agent calls. Uses local embeddings + a live quote.
// Seeds rows under a sentinel ticker and cleans them up after.
//
//   npm run test:memory

import path from 'node:path'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import {
  recordDecision,
  getRecentDecisions,
  searchSimilarDecisions,
  formatPriorDecisions,
  reviewDecisions,
} from '../src/lib/data/decisions'

const TT = 'ZZTEST' // sentinel ticker — never a real symbol
const TT2 = 'ZZPEER'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
  ok ? passed++ : failed++
}

async function cleanup() {
  await getDb().query('DELETE FROM decisions WHERE ticker = ANY($1)', [[TT, TT2]])
}

async function main() {
  console.log('\n=== Phase C memory smoke test ===\n')
  await cleanup() // start clean in case a prior run aborted

  // 1. record a decision (embeds the rationale)
  const id1 = await recordDecision({
    ticker: TT,
    action: 'BUY',
    approved: true,
    conviction: 'medium',
    priceAt: 100,
    rationale: 'Strong revenue growth and improving margins; AI demand tailwind outweighs valuation risk.',
    snapshot: { note: 'seed' },
  })
  check('recordDecision returns an id', typeof id1 === 'number' && id1 > 0, `#${id1}`)

  // a second, more recent decision on the same ticker
  const id2 = await recordDecision({
    ticker: TT,
    action: 'HOLD',
    approved: false,
    conviction: 'low',
    priceAt: 110,
    rationale: 'Evidence thinned out and the prior buy is extended; stand pat rather than add risk.',
  })

  // a semantically-related decision on a DIFFERENT ticker (for analogy recall)
  await recordDecision({
    ticker: TT2,
    action: 'BUY',
    approved: true,
    conviction: 'high',
    priceAt: 50,
    rationale: 'Accelerating revenue growth and expanding margins on strong AI-driven demand.',
  })

  // 2. recall the ticker's own recent decisions, newest first
  const recent = await getRecentDecisions(TT, 3)
  check('getRecentDecisions returns both rows', recent.length === 2, `${recent.length} rows`)
  check('ordered newest-first', recent[0]?.id === id2 && recent[1]?.id === id1, `${recent.map(r => r.id).join(',')}`)
  check('fields round-trip', recent[1]?.action === 'BUY' && recent[1]?.conviction === 'medium' && recent[1]?.priceAt === 100)

  // 3. format for prompt injection
  const block = formatPriorDecisions(recent)
  check('format includes action + basis', block.includes('BUY @ $100') && block.includes('HOLD @ $110'), '')
  check('format notes unreviewed outcome', /not yet reviewed/.test(block))

  // 4. semantic recall finds the analogous OTHER-ticker setup, excluding self
  const similar = await searchSimilarDecisions('revenue growth, margin expansion, AI demand', 3, TT)
  check('searchSimilarDecisions excludes the query ticker', similar.every(s => s.ticker !== TT), `tickers: ${similar.map(s => s.ticker).join(',')}`)
  const topPeer = similar.find(s => s.ticker === TT2)
  check('finds the analogous peer setup', !!topPeer && topPeer.similarity > 0.4, `sim ${topPeer?.similarity?.toFixed(3) ?? 'n/a'}`)

  // 5. review backfills realized return from a live quote (use a real ticker row)
  //    Seed a decision on a real symbol so the quote fetch succeeds, then review.
  await recordDecision({ ticker: 'AAPL', action: 'BUY', approved: true, priceAt: 1, rationale: 'test-memory review basis' })
  const { reviewed } = await reviewDecisions()
  check('reviewDecisions scored at least the seeded rows', reviewed >= 1, `${reviewed} reviewed`)
  const afterReview = await getRecentDecisions(TT, 1)
  check('realized return populated after review', afterReview[0]?.realizedReturn != null, `${afterReview[0]?.realizedReturn ?? 'null'}%`)

  // cleanup (leave the AAPL test row out — also clean it)
  await getDb().query("DELETE FROM decisions WHERE rationale = 'test-memory review basis'")
  await cleanup()

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`)
  await getDb().end()
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => {
  console.error('test:memory threw:', e instanceof Error ? e.message : e)
  process.exit(1)
})
