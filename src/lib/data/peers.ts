export async function getPeersData(ticker: string) {
  const res = await fetch(
    `https://finnhub.io/api/v1/stock/peers?symbol=${ticker}&token=${process.env.FINNHUB_API_KEY}`
  )
  if (!res.ok) throw new Error(`Finnhub API error: HTTP ${res.status}`)
  const peers = await res.json()
  if (!Array.isArray(peers)) throw new Error(`No peers data for ${ticker}`)

  return peers.filter((p: string) => p.toUpperCase() !== ticker.toUpperCase()).slice(0, 8)
}
