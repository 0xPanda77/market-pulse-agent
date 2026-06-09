// Test: Yahoo Finance RSS — stock news + market headlines
// No API key needed.

const TICKER = 'NVDA'

function parseRss(xml) {
  const items = []
  const itemRegex = /<item>([\s\S]*?)<\/item>/g
  let match
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1]
    const title   = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/)?.[1]?.trim() || ''
    const pubDate = block.match(/<pubDate>(.*?)<\/pubDate>/)?.[1]?.trim() || ''
    const link    = block.match(/<link>(.*?)<\/link>/)?.[1]?.trim()
               || block.match(/<guid[^>]*>(.*?)<\/guid>/)?.[1]?.trim() || ''
    items.push({ title, pubDate, link })
  }
  return items
}

// ── Stock-specific news ────────────────────────────────────────────────────
console.log(`\n=== YAHOO FINANCE RSS: ${TICKER} news ===`)
const stockFeedUrl = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${TICKER}&region=US&lang=en-US`
const stockRes = await fetch(stockFeedUrl, {
  headers: { 'User-Agent': 'Mozilla/5.0 (compatible; market-pulse-agent/1.0)' }
})

if (!stockRes.ok) {
  console.error(`HTTP ${stockRes.status} for stock feed`)
} else {
  const xml = await stockRes.text()
  const items = parseRss(xml)
  if (items.length === 0) {
    console.log('No items parsed — printing raw snippet:')
    console.log(xml.slice(0, 500))
  } else {
    items.slice(0, 5).forEach(i => console.log({ title: i.title, date: i.pubDate }))
    console.log(`\nTotal items: ${items.length}`)
  }
}

// ── Market top stories ─────────────────────────────────────────────────────
console.log(`\n=== YAHOO FINANCE RSS: market top stories ===`)
const marketFeedUrl = 'https://finance.yahoo.com/news/rssindex'
const marketRes = await fetch(marketFeedUrl, {
  headers: { 'User-Agent': 'Mozilla/5.0 (compatible; market-pulse-agent/1.0)' }
})

if (!marketRes.ok) {
  console.error(`HTTP ${marketRes.status} for market feed`)
} else {
  const xml = await marketRes.text()
  const items = parseRss(xml)
  if (items.length === 0) {
    console.log('No items parsed — printing raw snippet:')
    console.log(xml.slice(0, 500))
  } else {
    items.slice(0, 5).forEach(i => console.log({ title: i.title, date: i.pubDate }))
    console.log(`\nTotal items: ${items.length}`)
  }
}
