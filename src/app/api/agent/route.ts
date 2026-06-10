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
Rules:
- Always fetch real data with tools before drawing conclusions. Never invent numbers.
- Check the user's portfolio position first when a question is about "my" holdings.
- Chain tool calls logically: position/quote first, then news/sector/macro context, then fundamentals if needed.
- Be analytical and concise. Lead with the key finding, support with data.`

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
  const { question } = await req.json()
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
              throw part.error instanceof Error ? part.error : new Error(String(part.error))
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
        const message = error instanceof Error ? error.message : JSON.stringify(error)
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
