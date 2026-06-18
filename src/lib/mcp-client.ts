import path from 'node:path'
import { createMCPClient } from '@ai-sdk/mcp'
import { Experimental_StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import type { ToolSet } from 'ai'

declare global {
  var mcpClientPromise: ReturnType<typeof createMCPClient> | undefined
}

// Reuse one long-lived MCP client (and its subprocess) across requests and routes.
export function getMcpClient() {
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
// (e.g. get_watchlist). The MCP spec requires `params.arguments` to be a record
// when present, so coerce null/undefined input to {} before it reaches callTool().
export function withDefaultArguments(tools: ToolSet): ToolSet {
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

// Convenience: the full, ready-to-use tool set.
export async function getMcpTools(): Promise<ToolSet> {
  const client = await getMcpClient()
  return withDefaultArguments(await client.tools())
}
