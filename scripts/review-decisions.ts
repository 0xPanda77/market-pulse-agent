// Phase C reflection job: backfill realized returns on the decision log.
// For every logged decision with a price basis, fetch a live quote and store the
// % price move since the decision, so the next firm run can reflect on outcomes.
// Idempotent — safe to re-run / schedule as a cron alongside the Phase D trader.
//
//   npm run review:decisions

import path from 'node:path'
import { fileURLToPath } from 'node:url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

import { getDb } from '../src/lib/db'
import { reviewDecisions } from '../src/lib/data/decisions'

async function main() {
  console.log('\n=== Reviewing decisions (realized returns) ===\n')
  const { reviewed, details } = await reviewDecisions()
  if (reviewed === 0) {
    console.log('No decisions with a price basis to review yet.')
  } else {
    for (const d of details) {
      const sign = d.realizedReturn > 0 ? '+' : ''
      console.log(
        `#${d.id} ${d.ticker} ${d.action}: $${d.priceAt} → $${d.priceNow}  (${sign}${d.realizedReturn}%)`
      )
    }
    console.log(`\nReviewed ${reviewed} decision(s).`)
  }
  await getDb().end()
}

main().catch(e => {
  console.error('review:decisions threw:', e instanceof Error ? e.message : e)
  process.exit(1)
})
