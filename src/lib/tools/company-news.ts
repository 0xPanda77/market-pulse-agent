import { tool, zodSchema } from 'ai'
import { z } from 'zod'
import { getCompanyNewsData } from '@/lib/data/company-news'

const inputSchema = z.object({
  ticker: z.string().describe('Stock ticker symbol'),
  days: z.number().default(7).describe('How many days back to fetch news'),
})

export const getCompanyNews = tool({
  description: 'Get recent news headlines for a company. Returns up to 10 articles.',
  inputSchema: zodSchema(inputSchema),
  execute: async ({ ticker, days }: z.infer<typeof inputSchema>) =>
    getCompanyNewsData(ticker, days),
})
