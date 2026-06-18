// Phase A smoke test: verifies the RAG retrieval pipeline end-to-end
// (DB -> pgvector -> local embeddings -> search_filings data layer -> citations).
// Does NOT need the dev server. For the agent-level test use `npm run test:mcp`.
//
//   npm run test:rag

import path from 'node:path'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import { searchFilingsData } from '../src/lib/data/filings-search'

const TICKER = 'NVDA'
const MIN_ONTOPIC_SIM = 0.45 // all-MiniLM: on-topic ~0.5-0.65, off-topic ~0.1-0.25

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
  ok ? passed++ : failed++
}

async function main() {
  console.log(`\n=== Phase A RAG smoke test (${TICKER}) ===\n`)

  // 1. data present
  const { rows } = await getDb().query('SELECT count(*)::int n FROM filing_chunks WHERE ticker = $1', [TICKER])
  const n = rows[0].n
  check('filing_chunks has data', n > 0, `${n} chunks`)
  if (n === 0) {
    console.log('\nRun `npm run ingest:filings -- NVDA` first.\n')
    await getDb().end()
    process.exit(1)
  }

  // 2. on-topic query retrieves relevant, well-cited chunks
  const onTopic = await searchFilingsData(TICKER, 'China export controls and licensing restrictions on advanced GPUs', 5)
  const topSim = onTopic.matches[0]?.similarity ?? 0
  check('on-topic query returns matches', onTopic.matches.length > 0, `${onTopic.matches.length} matches`)
  check('top match is relevant', topSim >= MIN_ONTOPIC_SIM, `similarity ${topSim.toFixed(3)} (min ${MIN_ONTOPIC_SIM})`)
  const allCited = onTopic.matches.every(m => m.section && m.filingDate && m.url)
  check('every match carries citations', allCited, 'section + filingDate + url')

  // 3. a second on-topic query also works
  const compete = await searchFilingsData(TICKER, 'competition from other semiconductor and AI chip companies', 3)
  check('second on-topic query returns matches', (compete.matches[0]?.similarity ?? 0) >= MIN_ONTOPIC_SIM,
    `top similarity ${(compete.matches[0]?.similarity ?? 0).toFixed(3)}`)

  // 4. grounding sanity: an off-topic query should score clearly lower
  const offTopic = await searchFilingsData(TICKER, 'opening a chain of coffee shops and selling espresso drinks', 3)
  const offSim = offTopic.matches[0]?.similarity ?? 0
  check('off-topic query scores lower than on-topic', offSim < topSim,
    `off-topic ${offSim.toFixed(3)} < on-topic ${topSim.toFixed(3)}`)

  // show the top on-topic citation for eyeballing
  const top = onTopic.matches[0]
  console.log(`\nTop retrieved excerpt [${top.section} · ${top.source} · ${top.filingDate}] sim=${top.similarity.toFixed(3)}:`)
  console.log('  "' + top.text.slice(0, 220).replace(/\s+/g, ' ').trim() + '..."')

  console.log(`\n=== ${passed} passed, ${failed} failed ===\n`)
  await getDb().end()
  process.exit(failed > 0 ? 1 : 0)
}

main().catch(e => { console.error('test:rag threw:', e.message); process.exit(1) })
