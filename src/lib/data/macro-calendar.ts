import { parseRss } from './rss'

const MACRO_KEYWORDS = [
  'fed',
  'fomc',
  'rate',
  'inflation',
  'cpi',
  'jobs',
  'jobless',
  'payroll',
  'gdp',
  'treasury',
  'powell',
]

export async function getMacroCalendarData() {
  const res = await fetch('https://finance.yahoo.com/news/rssindex', {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; market-pulse-agent/1.0)' },
  })
  if (!res.ok) throw new Error(`Yahoo RSS error: HTTP ${res.status}`)

  const xml = await res.text()
  const items = parseRss(xml)

  const macro = items.filter(i =>
    MACRO_KEYWORDS.some(k => i.title.toLowerCase().includes(k))
  )
  const selected = (macro.length > 0 ? macro : items).slice(0, 8)

  return selected.map(i => ({ title: i.title, date: i.pubDate, link: i.link }))
}
