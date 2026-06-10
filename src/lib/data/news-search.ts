interface FinnhubArticle {
  datetime: number
  headline: string
  source: string
  summary: string
  url: string
}

export async function searchNewsData(query: string) {
  const res = await fetch(
    `https://finnhub.io/api/v1/news?category=general&token=${process.env.FINNHUB_API_KEY}`
  )
  if (!res.ok) throw new Error(`Finnhub API error: HTTP ${res.status}`)
  const news = await res.json()
  if (!Array.isArray(news)) throw new Error('Unexpected response from Finnhub general news')

  const q = query.toLowerCase()
  const matches = (news as FinnhubArticle[]).filter(
    n => n.headline?.toLowerCase().includes(q) || n.summary?.toLowerCase().includes(q)
  )

  return matches.slice(0, 10).map(n => ({
    date: new Date(n.datetime * 1000).toISOString().slice(0, 10),
    headline: n.headline,
    source: n.source,
    summary: n.summary?.slice(0, 300),
    url: n.url,
  }))
}
