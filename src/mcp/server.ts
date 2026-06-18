#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Load .env ourselves — when this server is spawned as a subprocess (by an MCP
// client over stdio) it won't automatically inherit the parent's --env-file.
const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.loadEnvFile(path.join(__dirname, '../../.env'))

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import { getPortfolioPositionData, getWatchlistData } from '../lib/data/portfolio'
import { getStockQuoteData } from '../lib/data/stock-quote'
import { getCompanyNewsData } from '../lib/data/company-news'
import { getSectorPerformanceData } from '../lib/data/sector-performance'
import { getMacroCalendarData } from '../lib/data/macro-calendar'
import { getInsiderTradesData } from '../lib/data/insider-trades'
import { searchNewsData } from '../lib/data/news-search'
import { getCompanyFinancialsData } from '../lib/data/company-financials'
import { getPeersData } from '../lib/data/peers'
import { searchFilingsData } from '../lib/data/filings-search'

function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] }
}

function err(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true }
}

const server = new McpServer({ name: 'market-pulse-agent', version: '0.1.0' })

server.registerTool(
  'get_portfolio_position',
  {
    description: 'Look up the user\'s current position (shares + avg buy price) for a ticker, from PostgreSQL.',
    inputSchema: { ticker: z.string().describe('Stock ticker symbol, e.g. NVDA') },
  },
  async ({ ticker }) => {
    try {
      return ok(await getPortfolioPositionData(ticker))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_watchlist',
  {
    description: "List the user's watchlist (tickers being tracked, with notes and price targets), from PostgreSQL.",
    inputSchema: {},
  },
  async () => {
    try {
      return ok(await getWatchlistData())
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_stock_quote',
  {
    description: 'Get the current stock price and daily % change for a ticker symbol.',
    inputSchema: { ticker: z.string().describe('Stock ticker symbol, e.g. NVDA') },
  },
  async ({ ticker }) => {
    try {
      return ok(await getStockQuoteData(ticker))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_company_news',
  {
    description: 'Get recent news headlines for a company. Returns up to 10 articles.',
    inputSchema: {
      ticker: z.string().describe('Stock ticker symbol'),
      days: z.number().default(7).describe('How many days back to fetch news'),
    },
  },
  async ({ ticker, days }) => {
    try {
      return ok(await getCompanyNewsData(ticker, days))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_sector_performance',
  {
    description:
      'Get today\'s % change for all 11 GICS sectors via SPDR sector ETF quotes (XLK, XLE, XLF, etc).',
    inputSchema: {},
  },
  async () => {
    try {
      return ok(await getSectorPerformanceData())
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_macro_calendar_today',
  {
    description:
      'Get today\'s top macro/market headlines (Fed, inflation, jobs, rates) from Yahoo Finance RSS.',
    inputSchema: {},
  },
  async () => {
    try {
      return ok(await getMacroCalendarData())
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_insider_trades',
  {
    description: 'Get the most recent Form 4 (insider trade) filings for a company from SEC EDGAR.',
    inputSchema: { ticker: z.string().describe('Stock ticker symbol') },
  },
  async ({ ticker }) => {
    try {
      return ok(await getInsiderTradesData(ticker))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'search_news',
  {
    description: 'Search recent general market news headlines for a keyword (e.g. company name, topic).',
    inputSchema: { query: z.string().describe('Keyword or phrase to search for') },
  },
  async ({ query }) => {
    try {
      return ok(await searchNewsData(query))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_company_financials',
  {
    description:
      'Get fundamental financial data for a company: latest quarterly revenue, profit, EPS, and balance sheet. ' +
      'Uses Alpha Vantage — call sparingly (25 req/day limit across all fundamentals tools).',
    inputSchema: { ticker: z.string().describe('Stock ticker symbol') },
  },
  async ({ ticker }) => {
    try {
      return ok(await getCompanyFinancialsData(ticker))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'get_peers',
  {
    description: 'Get a list of peer/competitor tickers for a company, for comparison.',
    inputSchema: { ticker: z.string().describe('Stock ticker symbol') },
  },
  async ({ ticker }) => {
    try {
      return ok(await getPeersData(ticker))
    } catch (e) {
      return err(e)
    }
  }
)

server.registerTool(
  'search_filings',
  {
    description:
      'Semantic search over the company\'s SEC filings (e.g. 10-K Risk Factors) to answer ' +
      'qualitative questions about what management discloses — risks, competition, regulatory ' +
      'exposure, strategy. Use this for "what does the company say about X" questions that ' +
      'numeric tools cannot answer. Returns the most relevant filing excerpts with citations.',
    inputSchema: {
      ticker: z.string().describe('Stock ticker symbol, e.g. NVDA'),
      query: z.string().describe('What to look for, e.g. "China export control risk"'),
    },
  },
  async ({ ticker, query }) => {
    try {
      return ok(await searchFilingsData(ticker, query))
    } catch (e) {
      return err(e)
    }
  }
)

const transport = new StdioServerTransport()
server.connect(transport)
