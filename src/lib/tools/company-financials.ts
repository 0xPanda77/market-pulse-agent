import { tool, zodSchema } from 'ai'
import { z } from 'zod'
import { getCompanyFinancialsData } from '@/lib/data/company-financials'

const inputSchema = z.object({
  ticker: z.string().describe('Stock ticker symbol'),
})

export const getCompanyFinancials = tool({
  description:
    'Get fundamental financial data for a company: latest quarterly revenue, profit, EPS, and balance sheet. ' +
    'Uses Alpha Vantage — call sparingly (25 req/day limit across all fundamentals tools).',
  inputSchema: zodSchema(inputSchema),
  execute: async ({ ticker }: z.infer<typeof inputSchema>) => getCompanyFinancialsData(ticker),
})
