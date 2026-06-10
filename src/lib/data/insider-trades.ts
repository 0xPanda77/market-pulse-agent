const HEADERS = { 'User-Agent': 'market-pulse-agent lyfunguk@gmail.com' }

interface CikEntry {
  cik: string
  cikNumber: number
  name: string
}

// EDGAR's full ticker->CIK map is ~1MB — fetch once and cache for the process lifetime
let tickerCikMap: Map<string, CikEntry> | null = null

async function loadTickerCikMap(): Promise<Map<string, CikEntry>> {
  if (tickerCikMap) return tickerCikMap

  const data = await fetch('https://www.sec.gov/files/company_tickers.json', {
    headers: HEADERS,
  }).then(r => r.json())

  const map = new Map<string, CikEntry>()
  for (const entry of Object.values(data) as Array<{ ticker: string; cik_str: number; title: string }>) {
    map.set(entry.ticker, {
      cik: String(entry.cik_str).padStart(10, '0'),
      cikNumber: entry.cik_str,
      name: entry.title,
    })
  }
  tickerCikMap = map
  return map
}

export async function getInsiderTradesData(ticker: string) {
  const map = await loadTickerCikMap()
  const match = map.get(ticker.toUpperCase())
  if (!match) throw new Error(`Ticker ${ticker} not found in EDGAR company list`)

  const submissions = await fetch(`https://data.sec.gov/submissions/CIK${match.cik}.json`, {
    headers: HEADERS,
  }).then(r => r.json())

  const recent = submissions.filings?.recent
  if (!recent) throw new Error(`No filings found for ${ticker}`)

  const filings: Array<{ filedDate: string; reportDate: string; url: string }> = []
  for (let i = 0; i < recent.form.length && filings.length < 5; i++) {
    if (recent.form[i] === '4') {
      const accession = recent.accessionNumber[i].replace(/-/g, '')
      filings.push({
        filedDate: recent.filingDate[i],
        reportDate: recent.reportDate[i],
        url: `https://www.sec.gov/Archives/edgar/data/${match.cikNumber}/${accession}/${recent.primaryDocument[i]}`,
      })
    }
  }

  return {
    ticker: ticker.toUpperCase(),
    company: match.name,
    recentForm4Count: filings.length,
    filings,
  }
}
