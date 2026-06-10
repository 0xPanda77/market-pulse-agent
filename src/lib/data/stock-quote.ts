export async function getStockQuoteData(ticker: string) {
  const res = await fetch(
    `https://finnhub.io/api/v1/quote?symbol=${ticker}&token=${process.env.FINNHUB_API_KEY}`
  )
  if (!res.ok) throw new Error(`Finnhub API error: HTTP ${res.status}`)
  const q = await res.json()
  if (q.c == null) throw new Error(`No quote data for ${ticker}`)
  return {
    ticker: ticker.toUpperCase(),
    price: q.c,
    change: parseFloat((q.c - q.pc).toFixed(2)),
    changePct: parseFloat((((q.c - q.pc) / q.pc) * 100).toFixed(2)),
    high: q.h,
    low: q.l,
    prevClose: q.pc,
  }
}
