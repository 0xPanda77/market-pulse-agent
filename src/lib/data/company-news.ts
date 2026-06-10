export async function getCompanyNewsData(ticker: string, days: number = 7) {
  const today = new Date()
  const from = new Date(today.getTime() - days * 24 * 60 * 60 * 1000)
  const fmt = (d: Date) => d.toISOString().slice(0, 10)

  const res = await fetch(
    `https://finnhub.io/api/v1/company-news?symbol=${ticker}&from=${fmt(from)}&to=${fmt(today)}&token=${process.env.FINNHUB_API_KEY}`
  )
  if (!res.ok) throw new Error(`Finnhub API error: HTTP ${res.status}`)
  const news = await res.json()
  if (!Array.isArray(news)) throw new Error(`No news data for ${ticker}`)

  return news.slice(0, 10).map((n: Record<string, unknown>) => ({
    date: new Date((n.datetime as number) * 1000).toISOString().slice(0, 10),
    headline: n.headline,
    source: n.source,
    summary: (n.summary as string)?.slice(0, 300),
  }))
}
