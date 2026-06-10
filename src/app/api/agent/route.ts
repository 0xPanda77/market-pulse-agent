import path from 'node:path'
import { createGroq } from '@ai-sdk/groq'
import { generateText, stepCountIs } from 'ai'
import { createMCPClient } from '@ai-sdk/mcp'
import { Experimental_StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'

const groq = createGroq({
  apiKey: process.env.GROQ_API_KEY,
})

const SYSTEM = `You are a stock research assistant with access to real market data tools,
including the user's own portfolio positions and watchlist.
Rules:
- Always fetch real data with tools before drawing conclusions. Never invent numbers.
- Check the user's portfolio position first when a question is about "my" holdings.
- Chain tool calls logically: position/quote first, then news/sector/macro context, then fundamentals if needed.
- Be analytical and concise. Lead with the key finding, support with data.`

declare global {
  // eslint-disable-next-line no-var
  var mcpClientPromise: ReturnType<typeof createMCPClient> | undefined
}

// Reuse one long-lived MCP client (and its subprocess) across requests
function getMcpClient() {
  if (!global.mcpClientPromise) {
    global.mcpClientPromise = createMCPClient({
      transport: new Experimental_StdioMCPTransport({
        command: process.execPath,
        args: [
          path.join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'),
          path.join(process.cwd(), 'src/mcp/server.ts'),
        ],
      }),
    })
  }
  return global.mcpClientPromise
}

export async function POST(req: Request) {
  const { question } = await req.json()

  const mcpClient = await getMcpClient()
  const tools = await mcpClient.tools()

  const { text, steps } = await generateText({
    model: groq('llama-3.3-70b-versatile'),
    system: SYSTEM,
    prompt: question,
    tools,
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
