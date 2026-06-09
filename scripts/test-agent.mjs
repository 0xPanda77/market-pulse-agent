// Spike test — run with the dev server running: npm run dev
// Usage: node scripts/test-agent.mjs

const QUESTION = 'Should I be worried about my NVDA position? It was bought at $120.'

console.log(`Asking: "${QUESTION}"\n`)
console.log('(tool call logs will appear in the Next.js server console)\n')

const res = await fetch('http://localhost:3000/api/agent', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ question: QUESTION }),
})

if (!res.ok) {
  console.error('HTTP error:', res.status, await res.text())
  process.exit(1)
}

const data = await res.json()

console.log('=== AGENT ANSWER ===')
console.log(data.answer)
console.log(`\n=== TOOL CALL SEQUENCE (${data.totalSteps} steps) ===`)
data.toolCallLog.forEach((call, i) =>
  console.log(`  ${i + 1}. ${call.tool}(${JSON.stringify(call.args)})`)
)
