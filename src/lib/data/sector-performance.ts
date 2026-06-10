// Alpha Vantage SECTOR is premium-only — use Finnhub quotes on SPDR sector ETFs instead
const SECTOR_ETFS: Record<string, string> = {
  Technology: 'XLK',
  Energy: 'XLE',
  Financials: 'XLF',
  Healthcare: 'XLV',
  Industrials: 'XLI',
  'Consumer Discretionary': 'XLY',
  Utilities: 'XLU',
  'Consumer Staples': 'XLP',
  'Real Estate': 'XLRE',
  Materials: 'XLB',
  'Communication Services': 'XLC',
}

export async function getSectorPerformanceData() {
  const key = process.env.FINNHUB_API_KEY
  return Promise.all(
    Object.entries(SECTOR_ETFS).map(async ([sector, etf]) => {
      const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${etf}&token=${key}`)
      if (!res.ok) throw new Error(`Finnhub API error: HTTP ${res.status} (${etf})`)
      const q = await res.json()
      return {
        sector,
        etf,
        changePct: q.pc ? parseFloat((((q.c - q.pc) / q.pc) * 100).toFixed(2)) : null,
      }
    })
  )
}
