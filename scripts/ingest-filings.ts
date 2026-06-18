// Ingest a company's latest 10-K Risk Factors into filing_chunks (pgvector).
// Usage: npm run ingest:filings -- NVDA   (defaults to NVDA)
//
// Pipeline: resolve CIK -> find latest 10-K -> fetch primary doc (HTML) ->
// strip to text -> extract "Item 1A. Risk Factors" -> chunk -> embed -> upsert.

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../.env'))

// Static imports are safe: db.ts / embeddings.ts read env lazily (at call time),
// not at import time, so loadEnvFile above takes effect before main() runs.
import { getDb } from '../src/lib/db'
import { embedDocuments, toVectorLiteral } from '../src/lib/embeddings'

const HEADERS = { 'User-Agent': 'market-pulse-agent lyfunguk@gmail.com' }
const TICKER = (process.argv[2] || 'NVDA').toUpperCase()
const FORM = '10-K'
const MAX_CHUNKS = 120
const CHUNK_WORDS = 500
const OVERLAP_WORDS = 50

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8217;|&#x2019;/gi, "'")
    .replace(/&#8220;|&#8221;|&#x201[cd];/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

// Extract the Risk Factors section. "Item 1A. Risk Factors" appears multiple
// times: in the table of contents (tiny span), as the real section header, and
// as cross-references in the MD&A ("see Item 1A. Risk Factors for ..."). The real
// section is the LONGEST span from a start header to the following
// "Item 1B. Unresolved Staff Comments" boundary — TOC spans are tiny and
// cross-refs have no closing 1B after them, so they're naturally excluded.
function extractRiskFactors(text: string): { section: string; label: string } {
  const lower = text.toLowerCase()
  const starts = [...lower.matchAll(/item\s*1a\.?\s*[-–.\s]*risk factors/g)].map(m => m.index!)
  const ends = [...lower.matchAll(/item\s*1b\.?\s*[-–.\s]*unresolved staff comments/g)].map(m => m.index!)

  let best: { start: number; end: number } | null = null
  for (const s of starts) {
    const e = ends.find(e => e > s)
    if (e === undefined) continue
    if (!best || e - s > best.end - best.start) best = { start: s, end: e }
  }

  if (!best) {
    // Fallback: 2nd "Item 1A" occurrence (skip TOC), capped span.
    const start = starts[1] ?? starts[0] ?? 0
    return { section: text.slice(start, Math.min(text.length, start + 200_000)), label: 'Risk Factors (approx)' }
  }
  return { section: text.slice(best.start, best.end), label: 'Risk Factors' }
}

function chunkWords(text: string): string[] {
  const words = text.split(/\s+/)
  const step = CHUNK_WORDS - OVERLAP_WORDS
  const chunks: string[] = []
  for (let i = 0; i < words.length; i += step) {
    chunks.push(words.slice(i, i + CHUNK_WORDS).join(' '))
    if (i + CHUNK_WORDS >= words.length) break
    if (chunks.length >= MAX_CHUNKS) break
  }
  return chunks
}

async function main() {
  console.log(`\n=== Ingesting latest ${FORM} for ${TICKER} ===`)

  // 1. ticker -> CIK
  const tickerMap = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: HEADERS }).then(r => r.json())
  const match = Object.values(tickerMap).find((c: any) => c.ticker === TICKER) as any
  if (!match) throw new Error(`Ticker ${TICKER} not found in EDGAR`)
  const cik = String(match.cik_str).padStart(10, '0')
  console.log(`CIK ${cik} — ${match.title}`)

  // 2. latest 10-K
  const submissions = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, { headers: HEADERS }).then(r => r.json())
  const recent = submissions.filings?.recent
  let idx = -1
  for (let i = 0; i < recent.form.length; i++) {
    if (recent.form[i] === FORM) { idx = i; break }
  }
  if (idx === -1) throw new Error(`No ${FORM} found for ${TICKER}`)
  const accession = recent.accessionNumber[idx]
  const filingDate = recent.filingDate[idx]
  const primaryDoc = recent.primaryDocument[idx]
  const accNo = accession.replace(/-/g, '')
  const docUrl = `https://www.sec.gov/Archives/edgar/data/${match.cik_str}/${accNo}/${primaryDoc}`
  console.log(`Filing ${accession} filed ${filingDate}\n${docUrl}`)

  // 3. fetch + strip + extract
  const html = await fetch(docUrl, { headers: HEADERS }).then(r => r.text())
  const text = htmlToText(html)
  const { section, label } = extractRiskFactors(text)
  console.log(`Extracted "${label}" — ${section.split(/\s+/).length} words`)

  // 4. chunk + embed
  const chunks = chunkWords(section)
  console.log(`Chunked into ${chunks.length} chunks (~${CHUNK_WORDS} words). Embedding...`)
  const vectors = await embedDocuments(chunks)
  console.log(`Embedded ${vectors.length} chunks at ${vectors[0].length} dims`)

  // 5. upsert (dedup by accession)
  const db = getDb()
  await db.query('DELETE FROM filing_chunks WHERE ticker = $1 AND accession = $2', [TICKER, accession])
  for (let i = 0; i < chunks.length; i++) {
    await db.query(
      `INSERT INTO filing_chunks
         (ticker, source, accession, section, filing_date, chunk_index, chunk_text, embedding, url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::vector,$9)`,
      [TICKER, FORM, accession, label, filingDate, i, chunks[i], toVectorLiteral(vectors[i]), docUrl]
    )
  }
  console.log(`✅ Inserted ${chunks.length} chunks for ${TICKER} ${FORM} (${accession})`)
  await db.end()
}

main().catch(e => {
  console.error('❌ Ingestion failed:', e.message)
  process.exit(1)
})
