import { tool, zodSchema } from 'ai'
import { z } from 'zod'

const inputSchema = z.object({
  ticker: z.string().describe('Stock ticker symbol, e.g. NVDA'),
})

export const getStockQuote = tool({
  description: 'Get the current stock price and daily % change for a ticker symbol.',
  inputSchema: zodSchema(inputSchema),
  execute: async ({ ticker }: z.infer<typeof inputSchema>) => {
    const res = await fetch(
      `https://finnhub.io/api/v1/quote?symbol=${ticker}&token=${process.env.FINNHUB_API_KEY}`
    )
    const q = await res.json()
    if (q.c == null) throw new Error(`No quote data for ${ticker}`)
    return {
      ticker,
      price: q.c,
      change: parseFloat((q.c - q.pc).toFixed(2)),
      changePct: parseFloat((((q.c - q.pc) / q.pc) * 100).toFixed(2)),
      high: q.h,
      low: q.l,
      prevClose: q.pc,
    }
  },
})
