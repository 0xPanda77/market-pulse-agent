// In-process tool set — the same 11 tools the MCP server exposes, but built with
// the AI SDK `tool()` helper so they run IN the Next.js process (no stdio
// subprocess). This is what the app uses in every environment, and it's what
// makes the firm deployable to Vercel serverless (you can't spawn `tsx
// src/mcp/server.ts` there). The MCP server (src/mcp/server.ts) is kept only for
// the `test:mcp` integration test.
//
// Each tool wraps the exact same `src/lib/data/*` function and returns the same
// CallToolResult-shaped output ({ content:[{type:'text',text}], isError? }) so
// parseToolOutput / summarizeToolResult work unchanged.

import { tool, type ToolSet } from 'ai'
import { z } from 'zod'

import { getPortfolioPositionData, getWatchlistData } from './data/portfolio'
import { getStockQuoteData } from './data/stock-quote'
import { getCompanyNewsData } from './data/company-news'
import { getSectorPerformanceData } from './data/sector-performance'
import { getMacroCalendarData } from './data/macro-calendar'
import { getInsiderTradesData } from './data/insider-trades'
import { searchNewsData } from './data/news-search'
import { getCompanyFinancialsData } from './data/company-financials'
import { getPeersData } from './data/peers'
import { searchFilingsData } from './data/filings-search'

function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] }
}
function err(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true }
}
// Wrap a data call so a thrown error becomes an isError result (matching MCP).
async function run(fn: () => Promise<unknown>) {
  try {
    return ok(await fn())
  } catch (e) {
    return err(e)
  }
}

let cached: ToolSet | undefined

export function getTools(): ToolSet {
  if (cached) return cached
  cached = {
    get_portfolio_position: tool({
      description: "Look up the user's current position (shares + avg buy price) for a ticker, from PostgreSQL.",
      inputSchema: z.object({ ticker: z.string().describe('Stock ticker symbol, e.g. NVDA') }),
      execute: ({ ticker }) => run(() => getPortfolioPositionData(ticker)),
    }),
    get_watchlist: tool({
      description: "List the user's watchlist (tickers being tracked, with notes and price targets), from PostgreSQL.",
      inputSchema: z.object({}),
      execute: () => run(() => getWatchlistData()),
    }),
    get_stock_quote: tool({
      description: 'Get the current stock price and daily % change for a ticker symbol.',
      inputSchema: z.object({ ticker: z.string().describe('Stock ticker symbol, e.g. NVDA') }),
      execute: ({ ticker }) => run(() => getStockQuoteData(ticker)),
    }),
    get_company_news: tool({
      description: 'Get recent news headlines for a company. Returns up to 10 articles.',
      inputSchema: z.object({
        ticker: z.string().describe('Stock ticker symbol'),
        days: z.number().default(7).describe('How many days back to fetch news'),
      }),
      execute: ({ ticker, days }) => run(() => getCompanyNewsData(ticker, days)),
    }),
    get_sector_performance: tool({
      description: "Get today's % change for all 11 GICS sectors via SPDR sector ETF quotes (XLK, XLE, XLF, etc).",
      inputSchema: z.object({}),
      execute: () => run(() => getSectorPerformanceData()),
    }),
    get_macro_calendar_today: tool({
      description: "Get today's top macro/market headlines (Fed, inflation, jobs, rates) from Yahoo Finance RSS.",
      inputSchema: z.object({}),
      execute: () => run(() => getMacroCalendarData()),
    }),
    get_insider_trades: tool({
      description: 'Get the most recent Form 4 (insider trade) filings for a company from SEC EDGAR.',
      inputSchema: z.object({ ticker: z.string().describe('Stock ticker symbol') }),
      execute: ({ ticker }) => run(() => getInsiderTradesData(ticker)),
    }),
    search_news: tool({
      description: 'Search recent general market news headlines for a keyword (e.g. company name, topic).',
      inputSchema: z.object({ query: z.string().describe('Keyword or phrase to search for') }),
      execute: ({ query }) => run(() => searchNewsData(query)),
    }),
    get_company_financials: tool({
      description:
        'Get fundamental financial data for a company: latest quarterly revenue, profit, EPS, and balance sheet. ' +
        'Uses Alpha Vantage — call sparingly (25 req/day limit across all fundamentals tools).',
      inputSchema: z.object({ ticker: z.string().describe('Stock ticker symbol') }),
      execute: ({ ticker }) => run(() => getCompanyFinancialsData(ticker)),
    }),
    get_peers: tool({
      description: 'Get a list of peer/competitor tickers for a company, for comparison.',
      inputSchema: z.object({ ticker: z.string().describe('Stock ticker symbol') }),
      execute: ({ ticker }) => run(() => getPeersData(ticker)),
    }),
    search_filings: tool({
      description:
        "Semantic search over the company's SEC filings (e.g. 10-K Risk Factors) to answer " +
        'qualitative questions about what management discloses — risks, competition, regulatory ' +
        'exposure, strategy. Use this for "what does the company say about X" questions that ' +
        'numeric tools cannot answer. Returns the most relevant filing excerpts with citations.',
      inputSchema: z.object({
        ticker: z.string().describe('Stock ticker symbol, e.g. NVDA'),
        query: z.string().describe('What to look for, e.g. "China export control risk"'),
      }),
      execute: ({ ticker, query }) => run(() => searchFilingsData(ticker, query)),
    }),
  }
  return cached
}
