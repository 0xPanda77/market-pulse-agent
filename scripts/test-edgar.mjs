// Test: SEC EDGAR — company info + recent Form 4 (insider trades)
// Docs: https://www.sec.gov/edgar/sec-api-documentation
// No API key needed. Rate limit: 10 req/sec, set User-Agent header required.

const HEADERS = { 'User-Agent': 'market-pulse-agent lyfunguk@gmail.com' }
const TICKER = 'NVDA'

// Step 1: resolve ticker → CIK via company tickers JSON
console.log(`\n=== RESOLVING CIK FOR: ${TICKER} ===`)
const tickerMap = await fetch(
  'https://www.sec.gov/files/company_tickers.json',
  { headers: HEADERS }
).then(r => r.json())

const match = Object.values(tickerMap).find(c => c.ticker === TICKER)
if (!match) {
  console.error(`Ticker ${TICKER} not found in EDGAR company list`)
  process.exit(1)
}

const cik = String(match.cik_str).padStart(10, '0')
console.log({ ticker: match.ticker, name: match.title, cik })

// Step 2: company submissions (recent filings metadata)
console.log(`\n=== RECENT FORM 4 FILINGS: ${TICKER} ===`)
const submissions = await fetch(
  `https://data.sec.gov/submissions/CIK${cik}.json`,
  { headers: HEADERS }
).then(r => r.json())

const recent = submissions.filings?.recent
if (!recent) {
  console.error('ERROR - no recent filings in response')
} else {
  // Filter to Form 4 (insider trades)
  const form4s = []
  for (let i = 0; i < recent.form.length; i++) {
    if (recent.form[i] === '4') {
      form4s.push({
        date:        recent.filingDate[i],
        accession:   recent.accessionNumber[i],
        reportDate:  recent.reportDate[i],
        primaryDoc:  recent.primaryDocument[i],
      })
    }
    if (form4s.length >= 5) break
  }

  if (form4s.length === 0) {
    console.log('No Form 4 filings found in recent history')
  } else {
    form4s.forEach(f => {
      const acc = f.accession.replace(/-/g, '')
      const url = `https://www.sec.gov/Archives/edgar/data/${match.cik_str}/${acc}/${f.primaryDoc}`
      console.log({ date: f.date, reportDate: f.reportDate, url })
    })
    console.log(`\nTotal Form 4s in recent history: ${recent.form.filter(f => f === '4').length}`)
  }
}

// Step 3: EDGAR full-text search for Form 4 (alternative approach)
console.log(`\n=== EDGAR SEARCH API: Form 4 for ${TICKER} ===`)
const searchRes = await fetch(
  `https://efts.sec.gov/LATEST/search-index?q=%22${TICKER}%22&forms=4&dateRange=custom&startdt=2025-01-01`,
  { headers: HEADERS }
).then(r => r.json())

const hits = searchRes.hits?.hits
if (!hits) {
  console.error('ERROR - unexpected shape:', JSON.stringify(searchRes).slice(0, 200))
} else {
  console.log(`Search returned ${searchRes.hits.total.value} Form 4 filings since 2025-01-01`)
  hits.slice(0, 3).forEach(h => console.log({
    filed:    h._source.file_date,
    entity:   h._source.entity_name,
    doc:      h._source.period_of_report,
  }))
}
