// Test: Finnhub — quote, company news, sector performance (via sector ETFs)
// Docs: https://finnhub.io/docs/api
// Note: Alpha Vantage SECTOR endpoint requires premium — using Finnhub ETF quotes instead

const KEY = process.env.FINNHUB_API_KEY
const BASE = 'https://finnhub.io/api/v1'
const TICKER = 'NVDA'

function get(path) {
  return fetch(`${BASE}${path}&token=${KEY}`).then(r => r.json())
}

// ── Quote ──────────────────────────────────────────────────────────────────
console.log(`\n=== QUOTE: ${TICKER} ===`)
const quote = await get(`/quote?symbol=${TICKER}`)
if (quote.c == null) {
  console.error('ERROR - raw response:', quote)
} else {
  console.log({
    current:    quote.c,
    open:       quote.o,
    high:       quote.h,
    low:        quote.l,
    prevClose:  quote.pc,
    change_pct: `${(((quote.c - quote.pc) / quote.pc) * 100).toFixed(2)}%`,
  })
}

// ── Company News ───────────────────────────────────────────────────────────
const today = new Date()
const weekAgo = new Date(today - 7 * 24 * 60 * 60 * 1000)
const fmt = d => d.toISOString().slice(0, 10)

console.log(`\n=== COMPANY NEWS: ${TICKER} (last 7 days) ===`)
const news = await get(`/company-news?symbol=${TICKER}&from=${fmt(weekAgo)}&to=${fmt(today)}`)
if (!Array.isArray(news)) {
  console.error('ERROR - raw response:', news)
} else if (news.length === 0) {
  console.log('No news returned — try extending the date range')
} else {
  news.slice(0, 5).forEach(n => console.log({
    date:    new Date(n.datetime * 1000).toISOString().slice(0, 10),
    source:  n.source,
    headline: n.headline,
  }))
  console.log(`\nTotal articles returned: ${news.length}`)
}

// ── Sector Performance (via sector ETFs) ──────────────────────────────────
// Alpha Vantage SECTOR is premium-only; Finnhub quote on SPDR ETFs is free
const SECTOR_ETFS = {
  Technology:       'XLK',
  Energy:           'XLE',
  Financials:       'XLF',
  Healthcare:       'XLV',
  Industrials:      'XLI',
  'Cons. Discr':    'XLY',
  Utilities:        'XLU',
  'Cons. Staples':  'XLP',
  'Real Estate':    'XLRE',
  Materials:        'XLB',
  'Comm. Services': 'XLC',
}

console.log(`\n=== SECTOR PERFORMANCE (via SPDR ETFs) ===`)
const sectorResults = await Promise.all(
  Object.entries(SECTOR_ETFS).map(async ([sector, etf]) => {
    const q = await get(`/quote?symbol=${etf}`)
    const pct = q.pc ? (((q.c - q.pc) / q.pc) * 100).toFixed(2) + '%' : 'n/a'
    return { sector, etf, change_pct: pct }
  })
)
sectorResults.forEach(r => console.log(r))
