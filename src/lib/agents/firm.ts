// The "trading firm" — a multi-agent pipeline (TradingAgents pattern) built on
// the Vercel AI SDK (no LangChain). Specialized analysts gather data via the MCP
// tools, a bull/bear pair debates, a trader proposes, and a risk manager gates
// the final recommendation. Each role is one scoped generateText call.
//
// Model tiering keeps it cheap on free tiers: the many analyst/debate calls use
// the fast 8B model; only the trader + risk manager use the 70B model.

import { generateText, stepCountIs, type ToolSet } from 'ai'
import { parseToolOutput, summarizeToolResult } from '@/lib/events/format'
import { getPortfolioPositionData } from '@/lib/data/portfolio'
import { getStockQuoteData } from '@/lib/data/stock-quote'
import {
  recordDecision,
  getRecentDecisions,
  searchSimilarDecisions,
  formatPriorDecisions,
} from '@/lib/data/decisions'
import { groq, MODELS, tracedGenerate, resetLlmUsage, getLlmUsage } from '@/lib/llm'

// Model tiering lives in @/lib/llm: tool-using roles (analysts) + decision roles
// (trader/risk) use SMART (70B); the no-tool debaters use FAST (8B).
const FAST = MODELS.FAST // bull/bear debate (no tools)
const SMART = MODELS.SMART // analysts (tools) + trader + risk manager

export type Emit = (type: string, payload: unknown) => Promise<void>

function pick(tools: ToolSet, names: string[]): ToolSet {
  return Object.fromEntries(Object.entries(tools).filter(([n]) => names.includes(n)))
}

// Emit the tool calls/results a role made (read from the completed steps).
async function emitSteps(steps: Awaited<ReturnType<typeof generateText>>['steps'], emit: Emit) {
  for (const step of steps) {
    for (const tc of step.toolCalls) {
      await emit('tool_call', { toolCallId: tc.toolCallId, tool: tc.toolName, args: tc.input })
    }
    for (const tr of step.toolResults) {
      const { data, isError } = parseToolOutput(tr.output)
      await emit('tool_result', {
        toolCallId: tr.toolCallId,
        tool: tr.toolName,
        summary: summarizeToolResult(tr.toolName, data, isError),
        raw: data,
        isError,
      })
    }
  }
}

interface AnalystSpec {
  role: string
  tools: string[]
  system: string
}

const ANALYSTS: AnalystSpec[] = [
  {
    role: 'Fundamentals Analyst',
    tools: ['get_company_financials', 'get_stock_quote', 'search_filings'],
    system:
      'You are the fundamentals analyst. Assess the company\'s financial health and what its ' +
      'SEC filings disclose (valuation, growth, margins, and any material risks management states). ' +
      'Use search_filings for qualitative risks. Be concise.',
  },
  {
    role: 'News & Sentiment Analyst',
    tools: ['get_company_news', 'search_news', 'get_insider_trades'],
    system:
      'You are the news & sentiment analyst. Summarize recent news themes, notable catalysts, and ' +
      'insider-trading signals. Judge whether the near-term narrative is positive, negative, or mixed.',
  },
  {
    role: 'Market Context Analyst',
    tools: ['get_stock_quote', 'get_sector_performance', 'get_macro_calendar_today'],
    system:
      'You are the market context analyst. Assess today\'s price action, how the stock\'s sector is ' +
      'doing, and any macro events that could move it. Judge whether the broad backdrop is a tailwind or headwind.',
  },
]

async function runAnalyst(spec: AnalystSpec, ticker: string, allTools: ToolSet, emit: Emit): Promise<string> {
  await emit('llm_thinking', { label: `${spec.role} analyzing ${ticker}...` })
  const prompt =
    `Analyze ${ticker}. Use your tools to gather real data first, then give a concise findings ` +
    `summary as 3-5 bullet points focused on your specialty. Cite the specific numbers or facts you found. ` +
    `Every figure must come from a tool result — never invent numbers.`
  try {
    const result = await tracedGenerate(
      { label: spec.role, system: spec.system, prompt },
      () =>
        generateText({
          model: groq(SMART),
          system: spec.system,
          prompt,
          tools: pick(allTools, spec.tools),
          stopWhen: stepCountIs(6),
        })
    )
    await emitSteps(result.steps, emit)
    await emit('agent_message', { role: spec.role, text: result.text })
    return `### ${spec.role}\n${result.text}`
  } catch (e) {
    // One analyst failing (e.g. a transient Groq tool-call error) shouldn't abort
    // the firm — degrade gracefully and let the rest of the pipeline proceed.
    const msg = e instanceof Error ? e.message : String(e)
    await emit('agent_message', { role: spec.role, text: `(Analysis unavailable — ${msg.slice(0, 120)})` })
    return `### ${spec.role}\n(unavailable this run)`
  }
}

async function runDebater(side: 'Bull' | 'Bear', ticker: string, findings: string, emit: Emit): Promise<string> {
  const stance = side === 'Bull' ? 'bullish case to BUY' : 'bearish case to AVOID or SELL'
  await emit('llm_thinking', { label: `${side} researcher building the ${stance}...` })
  const system =
    `You are the ${side.toLowerCase()} researcher at a trading firm. Argue the ${stance} for ${ticker}, ` +
    `using ONLY the analyst findings provided. Be specific and cite the findings. 3-4 sentences, persuasive but honest.`
  const prompt = `Analyst findings:\n${findings}\n\nMake the ${side} case for ${ticker}.`
  try {
    const result = await tracedGenerate(
      { label: `${side} Researcher`, system, prompt },
      () =>
        generateText({
          model: groq(FAST),
          system,
          prompt,
        })
    )
    await emit('agent_message', { role: `${side} Researcher`, text: result.text })
    return result.text
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await emit('agent_message', { role: `${side} Researcher`, text: `(${side} case unavailable — ${msg.slice(0, 120)})` })
    return `(${side} case unavailable)`
  }
}

const ACTION_RE = /\b(BUY|SELL|HOLD)\b/i

export interface FirmDecision {
  ticker: string
  action: 'BUY' | 'SELL' | 'HOLD'
  approved: boolean
  conviction: string | null
  decisionId: number | null // row id in `decisions` (null if logging failed)
  traderText: string
  riskText: string
}

export async function runFirm(
  ticker: string,
  allTools: ToolSet,
  emit: Emit,
  taskId?: number
): Promise<FirmDecision> {
  const T = ticker.toUpperCase()

  // Track free-tier LLM usage for this run (each run makes ~8-12 calls; retries
  // add to that). Reported at the end so daily-quota burn is visible.
  resetLlmUsage()

  // Current position is real data (not LLM-derived) — the firm's context.
  const pos = await getPortfolioPositionData(T).catch(() => ({ held: false }) as { held: boolean })
  const positionStr = pos.held
    ? `currently holding ${(pos as { shares: number }).shares} shares @ avg $${(pos as { avgBuyPrice: number }).avgBuyPrice}`
    : 'no current position'

  // 1. Analysts (sequential — keeps us under Groq free-tier RPM)
  const findingsParts: string[] = []
  for (const spec of ANALYSTS) {
    findingsParts.push(await runAnalyst(spec, T, allTools, emit))
  }
  const findings = findingsParts.join('\n\n')

  // 2. Bull vs Bear debate (one round each)
  const bull = await runDebater('Bull', T, findings, emit)
  const bear = await runDebater('Bear', T, findings, emit)

  // 2b. Memory recall (Phase C): the ticker's own recent decisions + how they
  // turned out, plus semantically-similar past setups on OTHER tickers. This is
  // the reflection signal fed to the trader & risk roles — what did we do before,
  // and did it work? (TradingAgents decision-log + FinMem reflection.)
  const recent = await getRecentDecisions(T, 3).catch(() => [])
  const similar = await searchSimilarDecisions(`${T} ${findings.slice(0, 500)}`, 2, T).catch(() => [])
  let memoryBlock = `Prior decisions on ${T}:\n${formatPriorDecisions(recent)}`
  if (similar.length > 0) {
    // Tag each analogy with its ticker (formatPriorDecisions omits it) so the
    // trader can tell "similar setup on AMD" from the current ticker's history.
    const taggedSimilar = similar
      .map(d => `- [${d.ticker}] ${formatPriorDecisions([d]).replace(/^- /, '')}`)
      .join('\n')
    memoryBlock += `\n\nSimilar past setups on other tickers:\n${taggedSimilar}`
  }
  await emit('agent_message', {
    role: 'Memory',
    text:
      recent.length === 0 && similar.length === 0
        ? `No prior decisions on record yet — this is the firm's first call on ${T}.`
        : memoryBlock,
  })

  // 3. Trader proposes (70B)
  await emit('llm_thinking', { label: 'Trader weighing the debate...' })
  const traderSystem =
    `You are the trader. Weigh the analyst findings, the bull/bear debate, AND the firm's memory of its ` +
    `own prior decisions (and how they turned out) before giving a recommendation for ${T}: BUY, SELL, or HOLD, ` +
    `with a conviction (low/medium/high) and a 2-3 sentence rationale. If memory shows a recent call that went ` +
    `wrong, factor that in. Begin your reply EXACTLY with: "RECOMMENDATION: <BUY|SELL|HOLD> | CONVICTION: <low|medium|high>".`
  const traderPrompt =
    `Findings:\n${findings}\n\nDebate:\nBULL: ${bull}\nBEAR: ${bear}\n\n` +
    `Firm memory:\n${memoryBlock}\n\n` +
    `Account context: ${positionStr}.\n\nGive your recommendation.`
  const trader = await tracedGenerate(
    { label: 'Trader', system: traderSystem, prompt: traderPrompt },
    () => generateText({ model: groq(SMART), system: traderSystem, prompt: traderPrompt })
  )
  await emit('agent_message', { role: 'Trader', text: trader.text })

  // 4. Risk manager gate (70B)
  await emit('llm_thinking', { label: 'Risk manager reviewing the proposal...' })
  const riskSystem =
    `You are the risk manager — the final gate before any action. Review the trader's recommendation for ${T} ` +
    `for prudence: avoid acting on thin or conflicting evidence, and avoid oversized conviction. You may APPROVE ` +
    `the recommendation, or REJECT and downgrade it (e.g. to HOLD). Begin your reply EXACTLY with: ` +
    `"DECISION: <APPROVE|REJECT> | FINAL: <BUY|SELL|HOLD>". Then 2-3 sentences explaining.`
  const riskPrompt =
    `Trader's recommendation:\n${trader.text}\n\nFirm memory:\n${memoryBlock}\n\n` +
    `Account context: ${positionStr}.\n\nReview and decide.`
  const risk = await tracedGenerate(
    { label: 'Risk Manager', system: riskSystem, prompt: riskPrompt },
    () => generateText({ model: groq(SMART), system: riskSystem, prompt: riskPrompt })
  )
  await emit('agent_message', { role: 'Risk Manager', text: risk.text })

  // Parse the final, gated action from the risk manager's "FINAL: X".
  const finalMatch = risk.text.match(/FINAL:\s*(BUY|SELL|HOLD)/i) ?? risk.text.match(ACTION_RE)
  const action = (finalMatch?.[1]?.toUpperCase() ?? 'HOLD') as 'BUY' | 'SELL' | 'HOLD'
  const approved = /DECISION:\s*APPROVE/i.test(risk.text)
  const conviction = trader.text.match(/CONVICTION:\s*(low|medium|high)/i)?.[1]?.toLowerCase() ?? null

  // Persist this decision to the firm's memory (Phase C). Capture a deterministic
  // quote as the return basis — per the determinism rule, the price is from code,
  // not the model. Memory logging must never abort the run.
  const priceAt = await getStockQuoteData(T).then(q => q.price).catch(() => null)
  let decisionId: number | null = null
  try {
    decisionId = await recordDecision({
      ticker: T,
      action,
      approved,
      conviction,
      priceAt,
      rationale: risk.text,
      snapshot: { trader: trader.text, position: positionStr, bull, bear },
      taskId,
    })
    await emit('agent_message', {
      role: 'Memory',
      text: `Logged decision #${decisionId}: ${action}${conviction ? ` (${conviction} conviction)` : ''}${priceAt != null ? ` at $${priceAt}` : ''} — recallable on the next run.`,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await emit('agent_message', { role: 'Memory', text: `(Could not log decision — ${msg.slice(0, 120)})` })
  }

  const usage = getLlmUsage()
  console.log(`[firm:${T}] LLM usage — ${usage.calls} calls (${usage.retries} retries)`)
  await emit('llm_usage', usage)

  await emit('final_message', {
    text: `Firm decision for ${T}: ${action}${approved ? '' : ' (risk-adjusted)'}.\n\n${risk.text}`,
  })

  return { ticker: T, action, approved, conviction, decisionId, traderText: trader.text, riskText: risk.text }
}
