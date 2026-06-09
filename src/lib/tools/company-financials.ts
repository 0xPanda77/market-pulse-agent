import { tool, zodSchema } from 'ai'
import { z } from 'zod'

const inputSchema = z.object({
  ticker: z.string().describe('Stock ticker symbol'),
})

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export const getCompanyFinancials = tool({
  description:
    'Get fundamental financial data for a company: latest quarterly revenue, profit, EPS, and balance sheet. ' +
    'Uses Alpha Vantage — call sparingly (25 req/day limit across all fundamentals tools).',
  inputSchema: zodSchema(inputSchema),
  execute: async ({ ticker }: z.infer<typeof inputSchema>) => {
    const key = process.env.ALPHA_VINTAGE_API_KEY
    const base = 'https://www.alphavantage.co/query'
    const get = (fn: string) =>
      fetch(`${base}?function=${fn}&symbol=${ticker}&apikey=${key}`).then(r => r.json())

    // Sequential with delay — AV rate-limits concurrent calls
    const income = await get('INCOME_STATEMENT')
    await sleep(1200)
    const earnings = await get('EARNINGS')
    await sleep(1200)
    const balance = await get('BALANCE_SHEET')

    const q = income?.quarterlyReports?.[0]
    const bs = balance?.quarterlyReports?.[0]
    const e = earnings?.quarterlyEarnings?.[0]

    if (!q) throw new Error(`No financials data for ${ticker} — may have hit AV rate limit`)

    return {
      ticker,
      period: q.fiscalDateEnding,
      revenue: q.totalRevenue,
      grossProfit: q.grossProfit,
      netIncome: q.netIncome,
      ebitda: q.ebitda,
      totalAssets: bs?.totalAssets,
      totalLiabilities: bs?.totalLiabilities,
      equity: bs?.totalShareholderEquity,
      cash: bs?.cashAndCashEquivalentsAtCarryingValue,
      longTermDebt: bs?.longTermDebt,
      eps: e?.reportedEPS,
      epsEstimate: e?.estimatedEPS,
      epsSurprisePct: e?.surprisePercentage,
    }
  },
})
