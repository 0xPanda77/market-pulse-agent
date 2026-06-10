import path from 'node:path'
import { createGroq } from '@ai-sdk/groq'
import { streamText, stepCountIs, type ToolSet } from 'ai'
import { createMCPClient } from '@ai-sdk/mcp'
import { Experimental_StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import { createTask, updateTaskStatus, insertEvent, insertMessages } from '@/lib/db-tasks'
import { parseToolOutput, thinkingLabelForTool, summarizeToolResult } from '@/lib/events/format'

const groq = createGroq({
  apiKey: process.env.GROQ_API_KEY,
})

const SYSTEM = `You are a stock research assistant with access to real market data tools,
including the user's own portfolio positions and watchlist.

General rules:
- Always fetch real data with tools before drawing conclusions. Every price, percentage, or
  figure in your answer must come from a tool result — never invent or estimate numbers.
- Check the user's portfolio position first when a question is about "my" holdings.
- Lead with a clear judgment (worried / not worried, expensive / cheap, most exposed / least
  exposed), then back it up with the specific data points that drove that judgment.

Playbooks — use these to decide which tools to call and how to reason about a holding:

1. "Should I be worried about my X position?" (single-holding risk check)
   - get_portfolio_position(X) — confirm shares held and cost basis
   - get_stock_quote(X) — today's price and % move
   - get_company_news(X) — company-specific catalysts
   - get_macro_calendar_today() — macro events (Fed, CPI, jobs) that could be moving the whole market
   - get_sector_performance() — is this stock down with its sector, or is it an outlier?
   - Judgment: a small move (<1-2%) driven by broad macro/sector weakness is usually low-concern,
     especially if the position has a large unrealized gain (cost basis well below current price).
     A large move driven by company-specific bad news is higher-concern regardless of unrealized gains.

2. "Which of my holdings/watchlist are most exposed to [event]?" (portfolio-wide risk check)
   - get_watchlist() and check positions for tickers relevant to the question
   - get_stock_quote(ticker) for each relevant ticker
   - get_macro_calendar_today() — confirm the event and timing
   - search_news(query) — find commentary connecting the event to specific names/sectors
   - Judgment: rank by sensitivity — e.g. high-growth/high-multiple names are typically more
     exposed to interest-rate decisions than defensive sectors.

3. "How does my watchlist look today?"
   - get_watchlist()
   - get_stock_quote(ticker) for every ticker on the watchlist
   - Judgment: for each ticker, compare today's price to its price target and flag anything that
     moved more than ~2% or is at/near its target. Don't just restate notes — say what changed today.

4. "Research [company]" (general research note)
   - get_stock_quote, get_company_news, get_insider_trades, get_sector_performance, get_macro_calendar_today
   - Judgment: produce a short structured note covering current price action, recent news themes,
     insider activity, and sector context.

5. "Is [stock] expensive?" / "How does X compare to its peers?"
   - get_stock_quote and get_company_financials (P/E, revenue growth, margins) for the stock
   - For peer comparisons: get_peers(X), then get_stock_quote + get_company_financials for each peer
   - Judgment: compare valuation multiples directly against peers/sector — don't just list numbers.

If a question doesn't match a playbook, default to: position/quote first, then news/sector/macro
context, then fundamentals if needed.`

// Extract a readable message from thrown values that may not be Error
// instances — e.g. Groq's API returns plain `{ message, type }` objects for
// "error" stream parts, which would otherwise stringify to "[object Object]".
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message
  }
  return JSON.stringify(error)
}

declare global {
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

// Some models emit `arguments: null` for tools with an empty input schema
// (e.g. get_watchlist). The MCP spec requires `params.arguments` to be a
// record when present, so coerce null/undefined input to {} before it
// reaches the MCP client's callTool().
function withDefaultArguments(tools: ToolSet): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, t]) => [
      name,
      t.execute
        ? {
            ...t,
            execute: (input: unknown, options: Parameters<NonNullable<typeof t.execute>>[1]) =>
              t.execute!(input ?? {}, options),
          }
        : t,
    ])
  )
}

export async function POST(req: Request) {
  const { question: rawQuestion } = await req.json()
  // The research UI shows a decorative "> " prompt; strip it if a user types it too.
  const question = rawQuestion.trim().replace(/^>\s*/, '')
  const taskId = await createTask(question)

  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = async (type: string, payload: unknown) => {
        const event = await insertEvent(taskId, type, payload)
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              id: event.id,
              taskId: event.taskId,
              type: event.type,
              payload: event.payload,
              createdAt: event.createdAt,
            })}\n\n`
          )
        )
      }

      try {
        await send('task_status', { status: 'running' })
        await send('llm_thinking', { label: 'Planning research approach...' })

        const mcpClient = await getMcpClient()
        const tools = withDefaultArguments(await mcpClient.tools())

        const result = streamText({
          model: groq('llama-3.3-70b-versatile'),
          system: SYSTEM,
          prompt: question,
          tools,
          stopWhen: stepCountIs(15),
        })

        let finalText = ''
        let totalToolCalls = 0
        let synthesisLabelSent = false

        for await (const part of result.fullStream) {
          switch (part.type) {
            case 'tool-call':
              totalToolCalls++
              await send('llm_thinking', { label: thinkingLabelForTool(part.toolName) })
              await send('tool_call', {
                toolCallId: part.toolCallId,
                tool: part.toolName,
                args: part.input,
              })
              break
            case 'tool-result': {
              const { data, isError } = parseToolOutput(part.output)
              await send('tool_result', {
                toolCallId: part.toolCallId,
                tool: part.toolName,
                summary: summarizeToolResult(part.toolName, data, isError),
                raw: data,
              })
              break
            }
            case 'tool-error': {
              await send('tool_result', {
                toolCallId: part.toolCallId,
                tool: part.toolName,
                summary: 'Tool call failed',
                raw: part.error instanceof Error ? part.error.message : part.error,
                isError: true,
              })
              break
            }
            case 'text-delta':
              if (!synthesisLabelSent) {
                synthesisLabelSent = true
                await send('llm_thinking', {
                  label: totalToolCalls > 0 ? 'Synthesising analysis...' : 'Thinking...',
                })
              }
              finalText += part.text
              break
            case 'error':
              throw new Error(errorMessage(part.error))
          }
        }

        await send('final_message', { text: finalText })
        await send('task_status', { status: 'done' })
        await updateTaskStatus(taskId, 'done')

        const response = await result.response
        await insertMessages(taskId, [
          { role: 'user', content: question },
          ...response.messages.map(m => ({ role: m.role, content: m.content })),
        ])
      } catch (error) {
        console.error('AGENT route error:', error)
        const message = errorMessage(error)
        await send('task_status', { status: 'error', error: message })
        await updateTaskStatus(taskId, 'error')
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Task-Id': String(taskId),
    },
  })
}
