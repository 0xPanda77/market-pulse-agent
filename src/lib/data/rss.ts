export interface RssItem {
  title: string
  pubDate: string
  link: string
}

export function parseRss(xml: string): RssItem[] {
  const items: RssItem[] = []
  const itemRegex = /<item>([\s\S]*?)<\/item>/g
  let match: RegExpExecArray | null
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1]
    const title = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/)?.[1]?.trim() || ''
    const pubDate = block.match(/<pubDate>(.*?)<\/pubDate>/)?.[1]?.trim() || ''
    const link =
      block.match(/<link>(.*?)<\/link>/)?.[1]?.trim() ||
      block.match(/<guid[^>]*>(.*?)<\/guid>/)?.[1]?.trim() ||
      ''
    items.push({ title, pubDate, link })
  }
  return items
}
