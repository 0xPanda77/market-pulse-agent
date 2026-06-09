import { tool, zodSchema } from 'ai'
import { z } from 'zod'

const inputSchema = z.object({
  ticker: z.string().describe('Stock ticker symbol'),
  days: z.number().default(7).describe('How many days back to fetch news'),
})

export const getCompanyNews = tool({
  description: 'Get recent news headlines for a company. Returns up to 10 articles.',
  inputSchema: zodSchema(inputSchema),
  execute: async ({ ticker, days }: z.infer<typeof inputSchema>) => {
    const today = new Date()
    const from = new Date(today.getTime() - days * 24 * 60 * 60 * 1000)
    const fmt = (d: Date) => d.toISOString().slice(0, 10)

    const res = await fetch(
      `https://finnhub.io/api/v1/company-news?symbol=${ticker}&from=${fmt(from)}&to=${fmt(today)}&token=${process.env.FINNHUB_API_KEY}`
    )
    const news = await res.json()
    if (!Array.isArray(news)) throw new Error(`No news data for ${ticker}`)

    return news.slice(0, 10).map((n: Record<string, unknown>) => ({
      date: new Date((n.datetime as number) * 1000).toISOString().slice(0, 10),
      headline: n.headline,
      source: n.source,
      summary: (n.summary as string)?.slice(0, 300),
    }))
  },
})
