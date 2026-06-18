// MCP tool results (without an outputSchema) come back as the raw
// CallToolResult shape: { content: [{ type: 'text', text: '<json>' }], isError? }.
// Unwrap that into the plain data our tools actually return.
export function parseToolOutput(output: unknown): { data: unknown; isError: boolean } {
  const result = output as { content?: Array<{ text?: string }>; isError?: boolean } | undefined
  const isError = !!result?.isError
  const text = result?.content?.[0]?.text

  if (typeof text === 'string') {
    try {
      return { data: JSON.parse(text), isError }
    } catch {
      return { data: text, isError }
    }
  }
  return { data: output, isError }
}

const THINKING_LABELS: Record<string, string> = {
  get_portfolio_position: 'Checking your position...',
  get_watchlist: 'Checking your watchlist...',
  get_stock_quote: 'Fetching live price...',
  get_company_news: 'Fetching recent news...',
  get_sector_performance: 'Checking sector performance...',
  get_macro_calendar_today: "Checking today's macro calendar...",
  get_insider_trades: 'Checking insider trading activity...',
  search_news: 'Searching news...',
  get_company_financials: 'Fetching fundamentals...',
  get_peers: 'Finding peer companies...',
}

export function thinkingLabelForTool(tool: string): string {
  return THINKING_LABELS[tool] ?? `Calling ${tool}...`
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function summarizeToolResult(tool: string, data: any, isError: boolean): string {
  if (isError) return typeof data === 'string' ? data : 'Tool call failed'

  switch (tool) {
    case 'get_stock_quote':
      return `${data.ticker} $${data.price} (${data.changePct >= 0 ? '+' : ''}${data.changePct}%)`
    case 'get_portfolio_position':
      return data.held ? `${data.shares} shares @ avg $${data.avgBuyPrice}` : `${data.ticker}: not held`
    case 'get_watchlist':
      return `${data.length} ticker(s) on watchlist`
    case 'get_company_news':
      return `${data.length} articles — top: "${data[0]?.headline ?? 'n/a'}"`
    case 'get_sector_performance': {
      const sorted = [...data].sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))
      const best = sorted[0]
      const worst = sorted[sorted.length - 1]
      return `Best: ${best?.sector} (${best?.changePct}%), Worst: ${worst?.sector} (${worst?.changePct}%)`
    }
    case 'get_macro_calendar_today':
      return `${data.length} headline(s) — top: "${data[0]?.title ?? 'n/a'}"`
    case 'get_insider_trades':
      return `${data.recentForm4Count} recent Form 4 filing(s) for ${data.company}`
    case 'search_news':
      return `${data.length} match(es) — top: "${data[0]?.headline ?? 'n/a'}"`
    case 'get_company_financials':
      return `Revenue ${data.revenue}, EPS ${data.eps}`
    case 'get_peers':
      return `Peers: ${data.join(', ')}`
    case 'search_filings':
      return `${data.matches?.length ?? 0} filing excerpt(s) — top match ${(
        (data.matches?.[0]?.similarity ?? 0) * 100
      ).toFixed(0)}% (${data.matches?.[0]?.section ?? 'n/a'})`
    default:
      return JSON.stringify(data).slice(0, 200)
  }
}
