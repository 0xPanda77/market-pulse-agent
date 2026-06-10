import { tool, zodSchema } from 'ai'
import { z } from 'zod'
import { getStockQuoteData } from '@/lib/data/stock-quote'

const inputSchema = z.object({
  ticker: z.string().describe('Stock ticker symbol, e.g. NVDA'),
})

export const getStockQuote = tool({
  description: 'Get the current stock price and daily % change for a ticker symbol.',
  inputSchema: zodSchema(inputSchema),
  execute: async ({ ticker }: z.infer<typeof inputSchema>) => getStockQuoteData(ticker),
})
