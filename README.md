# Market Pulse — Autonomous Multi-Agent Trading Firm

An **autonomous, multi-agent LLM system** that runs itself: once a day a "trading firm" of
specialized agents researches a stock, debates it, recalls how its past calls turned out, makes a
**BUY / SELL / HOLD** decision behind a risk gate, and places a **guarded paper trade** on Alpaca —
with **no human in the loop**.

> **Live:** https://market-pulse-agent-navy.vercel.app · **Decision log:** `/activity`

This is an **AI-engineering portfolio artifact**. It is sold on the *architecture* — autonomous
agents, planning, tool use, RAG, memory, and guarded execution — never on P&L. Everything runs on
**free LLM tiers** (Groq).

---

## The loop (this is the whole point)

There is no prompt and no human. A cron tick is the trigger. One tick ≈ 10s, ~7–12 LLM calls.

```
        ┌──────────────────────── Vercel Cron (weekdays, market open) ────────────────────────┐
        │                                                                                      │
        ▼                                                                                      │
  runWatchlistSweep()  ──for each ticker──►  runFirm(ticker)  ──►  executeDecision(decision)   │
                                                   │                       │                   │
   ┌───────────────────────────────────────────────┘                      │                   │
   │  THE FIRM (multi-agent pipeline)                                      │  THE HANDS         │
   │                                                                       │  (guarded write)   │
   │  1. Analysts      fundamentals · news/sentiment · market context      │  • risk-approved?  │
   │       │           (each an LLM call that uses live-data tools + RAG)  │  • size in code    │
   │       ▼                                                               │    (≤5% equity)    │
   │  2. Bull vs Bear  one-round debate over the findings                  │  • ≤3 trades/day   │
   │       ▼                                                               │  • market order →  │
   │  3. Memory        recall prior calls + how they did  (reflection)     │    Alpaca paper    │
   │       ▼                                                               │  • or logged skip  │
   │  4. Trader        RECOMMENDATION: BUY|SELL|HOLD + conviction          │                    │
   │       ▼                                                               └────────────────────┘
   │  5. Risk gate     APPROVE / downgrade — the only path to an action
   │       ▼
   │  6. Record        decision + rationale + embedding → Postgres
   └──────────────────────────────────────────────────────────────────────────────────────────►
                                          (then reviewDecisions() refreshes realized returns)
```

Entry points, if you want to read the code in order:

| Step | File |
|---|---|
| Cron trigger | `src/app/api/cron/run-firm/route.ts` |
| Sweep (loop over tickers) | `src/lib/agents/sweep.ts` → `runWatchlistSweep` |
| The firm (the brain) | `src/lib/agents/firm.ts` → `runFirm` |
| The tools | `src/lib/tools.ts` → `getTools` |
| Guarded execution (the hands) | `src/lib/agents/execute.ts` → `executeDecision` |
| Memory (read + write) | `src/lib/data/decisions.ts` |

## Two loops, not one

The interesting part is that there are **two** distinct loops layered together:

**1. The inner tool loop** — inside a single agent. Each analyst is one `generateText` call with a
tool subset. The Vercel AI SDK runs the agentic loop automatically: *model → tool calls → results →
model → …* until the model returns prose or `stopWhen: stepCountIs(6)` trips. You supply the tools;
the SDK owns the loop.

```ts
// src/lib/agents/firm.ts — one analyst
const result = await generateText({
  model: groq(SMART),
  system: spec.system,                 // "You are the fundamentals analyst…"
  prompt,                              // "Analyze NVDA. Use your tools first…"
  tools: pick(allTools, spec.tools),   // only this analyst's allowed tools
  stopWhen: stepCountIs(6),            // safety cap on tool rounds
})
// result.text  = the findings · result.steps = every tool call + result
```

**2. The outer orchestration loop** — `runFirm` is plain sequential `await`s that thread one agent's
text into the next agent's prompt. There is **no shared hidden state** between agents: `findings` is
a string, `bull`/`bear` are strings, the memory block is a string — they're concatenated into the
trader's prompt. *That string-plumbing around `generateText` is the entire "multi-agent" mechanism.*

## What grounds the decisions

- **RAG over SEC filings** (Phase A). The fundamentals analyst can call `search_filings(ticker,
  query)`, which embeds the query and cosine-ranks chunks of the company's 10-K *Risk Factors* in
  **pgvector**, returning cited excerpts. Ingestion: `npm run ingest:filings -- NVDA`.
- **Memory & reflection** (Phase C). Every decision is logged to a `decisions` table (with the
  rationale embedded for semantic recall). Before the trader runs, the firm recalls the ticker's
  recent calls *and how they turned out* (realized return), plus semantically-similar setups on
  other tickers. A nightly-style `reviewDecisions()` backfills realized returns so the firm learns
  from outcomes. Observed effect: recall of a flat prior BUY flipped a fresh run BUY → HOLD.
- **Determinism rule.** Every number that matters — prices, position sizes, the return basis — comes
  from a tool or from code. The LLM reasons and narrates; it is **never** the source of a figure.

## Guardrails (the one write-action is fenced)

`executeDecision` is the only thing that can place an order, and it is deliberately deterministic —
the LLM picks *direction*, **code** owns *size* and every guard:

- **Paper only** — no real capital, ever.
- **Risk-approved** — a HOLD or a rejected call never trades.
- **Position cap** — ≤ 5% of account equity per name (`MAX_POSITION_PCT`), sized in code.
- **Daily trade cap** — ≤ 3 trades/ticker/day (`MAX_TRADES_PER_DAY`); dry-runs count too.
- **Free-tier budget** — the sweep stops past `DAILY_LLM_CALL_BUDGET` LLM calls so an unattended loop
  can't exhaust the daily quota.

Every attempt is written to a `trades` table (`submitted | dry_run | skipped | rejected`) — the audit
trail and the source for the daily cap. Without Alpaca keys the executor runs **dry-run**: it sizes
and guards the order, then logs a would-be trade instead of submitting.

## Resilience

Groq occasionally returns a transient "Failed to call a function" on tool-calling — fine when a human
can retry, fatal for an unattended cron. `src/lib/llm.ts` wraps every call in a **quota-aware retry**:
it retries only transient errors (the tool-call glitch, 5xx, brief 429s, network), **never**
deterministic ones (400/401) or **daily-cap** 429s (a re-attempt can't fix those and just burns the
day's budget), caps attempts, and fails fast on a long `Retry-After`. A per-run usage counter makes
quota burn observable.

## Observability

Every agent step streams to an `events` table and the UI:

- **`/activity`** — the decision log grouped by day: BUY/SELL/HOLD badges, conviction, price,
  realized return, the resulting guarded trade, and an **expandable LLM execution log** per decision
  (every role's reasoning + every tool call/result). Backed by `/api/decisions`; each decision links
  to its run via `decisions.task_id`.
- **Two event schemas, never one.** `messages` = raw model-facing tool blocks (internal). `events` =
  clean, typed UI events (what the feed renders). The split is enforced.
- `trace:firm` writes a full prompt-by-prompt trace of a run to `results/` for inspection.

## Tech stack

- **Framework:** Next.js (App Router) on **Vercel** (serverless functions + Cron)
- **Agents:** Vercel AI SDK (`generateText` / `streamText` + tools) — provider-swappable in one import
- **LLM:** Groq — Llama 3.3 **70B** (tool-using analysts + trader + risk), Llama 3.1 **8B** (no-tool debaters)
- **DB:** Postgres + **pgvector** — **Neon** in prod, Docker locally
- **Embeddings:** `all-MiniLM-L6-v2` (384-dim) — local Transformers.js for ingestion, **hosted HF
  Inference API** for query-time on serverless (same model → same vector space)
- **Execution:** Alpaca **paper** trading API
- **Data:** Finnhub (quotes/news/sectors), Alpha Vantage (fundamentals), SEC EDGAR (filings/Form 4),
  Yahoo Finance RSS (macro)

## Running locally

```bash
# 1. Postgres + pgvector (Docker), then migrate + seed
npm run db:migrate && npm run db:migrate:rag && npm run db:migrate:memory && npm run db:migrate:exec
npm run db:seed
npm run ingest:filings -- NVDA      # ingest NVDA's 10-K into pgvector

# 2. Dev server
npm run dev                         # http://localhost:3000  (3001 if 3000 is taken)

# 3. See the whole workflow on the terminal (real LLM, mock position + memory, full trace)
npm run trace:firm -- NVDA

# 4. Run the autonomous sweep locally (dry-run until Alpaca keys are set)
npm run run:sweep
```

Tests (no/low cost): `test:rag`, `test:memory`, `test:retry`, `test:exec`, `test:alpaca`,
`review:decisions`.

### Env

`GROQ_API_KEY`, `FINNHUB_API_KEY`, `ALPHA_VINTAGE_API_KEY`, `DATABASE_URL`, `HUGGINGFACE_TOKEN`
(hosted embeddings), `ALPACA_KEY` / `ALPACA_SECRET` (omit to stay dry-run), `TRADE_TICKERS` (default
`NVDA`), `CRON_SECRET`, and optionally `MAX_POSITION_PCT` / `MAX_TRADES_PER_DAY` /
`DAILY_LLM_CALL_BUDGET`.

## Deployment notes (serverless)

Two things work locally but not on serverless, and are handled:

1. **Tools run in-process** (`src/lib/tools.ts`) instead of via a spawned MCP stdio subprocess —
   Vercel functions can't spawn `tsx src/mcp/server.ts`. (The MCP server is kept only for `test:mcp`.)
2. **Query-time embeddings use the hosted HF API**; the heavy local Transformers.js model is a dynamic
   import + `serverExternalPackages`, so it's never bundled into a function.

Cron is defined in `vercel.json` (`/api/cron/run-firm`, `30 13 * * 1-5` ≈ US market open), guarded by
`CRON_SECRET`.

---

## Roadmap / under consideration (not built — to decide later)

The execution layer is intentionally minimal (one daily market order). Candidate upgrades, in
rough priority:

- **Stop-loss / take-profit via Alpaca bracket orders.** Attach `stop_loss` + `take_profit` legs to
  each entry. Per the determinism rule, prefer **code-derived levels** (e.g. stop −X%, target +Y%,
  optionally conviction-scaled) computed from the decision-time quote — the LLM still only decides
  direction. (Alternative: let the trader/risk *propose* levels, with code validating bounds.)
  Touches `submitMarketOrder` (add a `limit_price` / `order_class: 'bracket'` path), a level-deriving
  helper, config (`STOP_LOSS_PCT`, `TARGET_PCT`), and the `trades` row + Activity UI to show levels.
- **Limit orders** instead of market orders — never fill worse than the decision-time quote (± a
  buffer), so there's price control / slippage protection.
- **More frequent / intraday runs** — add cron ticks (e.g. mid-day and near close) so the firm can
  react during the day, still within the daily trade + LLM-call caps. (Note: market orders today
  only act once daily at the cron tick; there's no intraday price watching.)
- **Multi-ticker** — widen `TRADE_TICKERS` beyond NVDA once per-run cost/latency is validated against
  the free-tier budget.
- **P&L view** on the dashboard — current Alpaca positions + unrealized gain/loss alongside the
  decision log.
- **Durable "watch" tasks** (Phase F) — a `set_price_alert` suspending tool + event-driven resume via
  a durable-execution engine (e.g. Inngest), for long-horizon agents that survive restarts.

See `AUTONOMOUS_TRADER_BUILD_PLAN.md` for the full phase-by-phase build log (Phases A–E) and learnings.
