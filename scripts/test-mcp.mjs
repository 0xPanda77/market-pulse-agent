// Spawns the MCP server over stdio and calls every registered tool once.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const transport = new StdioClientTransport({
  command: 'npx',
  args: ['tsx', 'src/mcp/server.ts'],
})

const client = new Client({ name: 'market-pulse-test-client', version: '0.1.0' })
await client.connect(transport)

const { tools } = await client.listTools()
console.log(`\nDiscovered ${tools.length} tools:`)
tools.forEach(t => console.log(`  - ${t.name}`))

const calls = [
  { name: 'get_portfolio_position', args: { ticker: 'NVDA' } },
  { name: 'get_portfolio_position', args: { ticker: 'AMD' } },
  { name: 'get_watchlist', args: {} },
  { name: 'get_stock_quote', args: { ticker: 'NVDA' } },
  { name: 'get_company_news', args: { ticker: 'NVDA', days: 7 } },
  { name: 'get_sector_performance', args: {} },
  { name: 'get_macro_calendar_today', args: {} },
  { name: 'get_insider_trades', args: { ticker: 'NVDA' } },
  { name: 'search_news', args: { query: 'fed' } },
  { name: 'get_peers', args: { ticker: 'NVDA' } },
  { name: 'search_filings', args: { ticker: 'NVDA', query: 'China export control risk' } },
  // Skipped by default — Alpha Vantage is capped at 25 req/day across the project.
  // { name: 'get_company_financials', args: { ticker: 'NVDA' } },
]

for (const { name, args } of calls) {
  console.log(`\n${'='.repeat(60)}`)
  console.log(`CALL: ${name}(${JSON.stringify(args)})`)
  console.log('='.repeat(60))
  try {
    const result = await client.callTool({ name, arguments: args })
    const text = result.content?.[0]?.text ?? '(no content)'
    console.log(result.isError ? `ERROR: ${text}` : text.slice(0, 1000))
  } catch (e) {
    console.error('THREW:', e.message)
  }
}

await client.close()
