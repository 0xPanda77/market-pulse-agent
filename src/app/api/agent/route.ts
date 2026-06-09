import { createGroq } from '@ai-sdk/groq'
import { generateText, stepCountIs } from 'ai'
import { getStockQuote } from '@/lib/tools/stock-quote'
import { getCompanyNews } from '@/lib/tools/company-news'
import { getCompanyFinancials } from '@/lib/tools/company-financials'

const groq = createGroq({
  apiKey: process.env.GROQ_API_KEY,
})

const SYSTEM = `You are a stock research assistant with access to real market data tools.
Rules:
- Always fetch real data with tools before drawing conclusions. Never invent numbers.
- Chain tool calls logically: get a quote first, then news, then financials if needed.
- Be analytical and concise. Lead with the key finding, support with data.`

export async function POST(req: Request) {
  const { question } = await req.json()

  const { text, steps } = await generateText({
    model: groq('llama-3.3-70b-versatile'),
    system: SYSTEM,
    prompt: question,
    tools: {
      get_stock_quote: getStockQuote,
      get_company_news: getCompanyNews,
      get_company_financials: getCompanyFinancials,
    },
    stopWhen: stepCountIs(15),
  })

  // Log every step to the server console — this is the spike validation
  console.log(`\n${'='.repeat(60)}`)
  console.log(`QUESTION: ${question}`)
  console.log('='.repeat(60))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  steps.forEach((step: any, i: number) => {
    if (step.toolCalls && step.toolCalls.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      step.toolCalls.forEach((call: any) => {
        console.log(`\n[Step ${i + 1}] TOOL CALL → ${call.toolName}`)
        console.log('  input:', JSON.stringify(call.input, null, 2))
      })
    }
    if (step.toolResults && step.toolResults.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      step.toolResults.forEach((result: any) => {
        console.log(`[Step ${i + 1}] TOOL RESULT ← ${result.toolName}`)
        console.log('  output:', JSON.stringify(result.output).slice(0, 400))
      })
    }
    if (step.text) {
      console.log(`[Step ${i + 1}] LLM TEXT: ${step.text.slice(0, 300)}`)
    }
  })
  console.log(`\n${'='.repeat(60)}`)
  console.log('FINAL ANSWER:')
  console.log(text)
  console.log('='.repeat(60))

  return Response.json({
    answer: text,
    totalSteps: steps.length,
    toolCallLog: steps.flatMap((step: any) =>
      (step.toolCalls ?? []).map((call: any) => ({
        tool: call.toolName,
        input: call.input,
      }))
    ),
  })
}
