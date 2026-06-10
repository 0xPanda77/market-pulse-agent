# Market Pulse Agent

A personal portfolio research agent built as an MCP server playground. The agent orchestrates multiple tools across different data sources to answer questions about your portfolio and the market.

## The Core Idea

The key differentiator is **multi-step tool orchestration** — not just fetching market data, but an agent that plans and executes a research workflow across 5 different tools, combining public market data with your personal portfolio data stored in PostgreSQL.

**Demo question:** *"Should I be worried about my NVDA position?"*

The agent reasons across:
```
1. get_portfolio_position("NVDA")   → you own 50 shares at $120 avg
2. get_stock_quote("NVDA")         → currently $108, -10% today
3. get_company_news("NVDA")        → earnings miss, guidance cut
4. get_sector_performance("tech")  → sector broadly down 3%
5. get_macro_calendar_today()      → Fed meeting tomorrow
```
Then synthesises all of that into one coherent answer.

The **playground UI** shows every tool call the agent made, in order, with arguments and responses — you can watch it think.

## Tech Stack

- **Frontend:** Next.js App Router, React, shadcn/ui, Tailwind CSS
- **Backend:** Next.js API routes, MCP server (TypeScript)
- **Database:** PostgreSQL (portfolio, watchlist, positions, saved briefings)
- **LLM:** Llama 3.3 70B via Groq (free tier — 14,400 req/day, no credit card)
- **AI SDK:** Vercel AI SDK v6 (`@ai-sdk/groq`) — manages the agent loop + tool calling; swap provider with one import change

## Free APIs

| API | What it provides | Limit | Confirmed |
|-----|-----------------|-------|-----------|
| Finnhub | Stock quotes, company news, sector ETF quotes | 60 req/min | ✅ |
| Alpha Vantage | Income statement, balance sheet, earnings | **25 req/day** | ✅ |
| SEC EDGAR | Insider trades (Form 4), filings | 10 req/sec, no key | ✅ |
| Yahoo Finance RSS | Stock news + market headlines | No stated limit | ✅ |
| Groq | Llama 3.3 70B LLM | 14,400 req/day, no credit card | ✅ |

### Free Tier Notes (validated 2026-06-08)

**Finnhub**
- 60 req/min is generous — no caching required for quote + news calls during a single agent run
- `company-news` returns up to 250 articles per call; filter to last 7 days

**Alpha Vantage**
- Free tier is 25 req/day — much tighter than the 500/day often cited in old docs
- `SECTOR` endpoint returns `{}` on free tier — it is premium-only; use Finnhub SPDR ETF quotes instead
- Each fundamentals call (INCOME_STATEMENT, BALANCE_SHEET, EARNINGS) costs 1 of your 25 daily quota
- With 3 fundamentals tools, a single agent run asking about 3 tickers would exhaust the full daily quota

**SEC EDGAR**
- `submissions/{CIK}` endpoint is the reliable path for Form 4 insider trades
- The full-text search API (`efts.sec.gov`) returns results but `entity_name` and `period_of_report` fields were undefined in practice — skip it, stick to submissions
- Must include a `User-Agent` header with contact info or requests get blocked

**Yahoo Finance RSS**
- `feeds.finance.yahoo.com/rss/2.0/headline?s={ticker}` — stock-specific news, 20 items
- `finance.yahoo.com/news/rssindex` — market top stories, 48 items
- No auth, no rate limit stated; be polite with a User-Agent header

### Caching Strategy

Because Alpha Vantage has a hard 25 req/day cap, caching is not optional — it is required.

| Data | Staleness tolerance | Cache TTL |
|------|--------------------|-----------| 
| Stock quote | Near real-time | 1 min |
| Company news | Semi-fresh | 15 min |
| Sector performance (ETFs) | Semi-fresh | 15 min |
| Macro RSS headlines | Semi-fresh | 30 min |
| EDGAR Form 4 filings | Daily | 24 hrs |
| Income statement | Quarterly | 24 hrs |
| Balance sheet | Quarterly | 24 hrs |
| Earnings | Quarterly | 24 hrs |

**Implementation:** cache results in PostgreSQL with a `cached_at` timestamp. Before calling an external API, check if a fresh row exists. Fundamentals for a given ticker only need one fetch per day maximum — after that, serve from DB for the rest of the day.

## MCP Tools

```typescript
get_portfolio_position(ticker)     // PostgreSQL — your positions
get_watchlist()                    // PostgreSQL — your tracked stocks
get_stock_quote(ticker)            // Finnhub — live price + % change
get_company_news(ticker, days)     // Finnhub — recent news articles
get_sector_performance()           // Finnhub — SPDR ETF quotes for all 11 sectors (Alpha Vantage SECTOR is premium-only)
get_macro_calendar_today()         // Yahoo Finance RSS — Fed/earnings events
get_insider_trades(ticker)         // SEC EDGAR — recent insider activity
search_news(query)                 // RSS feeds — keyword news search
get_company_financials(ticker)     // Alpha Vantage — income statement, balance sheet, earnings (P/E, revenue growth, debt)
get_peers(ticker)                  // Finnhub — list of peer/competitor tickers for comparison
```

## PostgreSQL Schema

```sql
-- User's portfolio positions
positions (
  id, ticker, shares, avg_buy_price, created_at
)

-- Stocks to watch (no position yet)
watchlist (
  id, ticker, notes, price_target, added_at
)

-- Agent task lifecycle (one row per user question)
tasks (
  id, question, status (running | done | error), created_at, updated_at
)

-- Full model-facing conversation per task (tool_use / tool_result blocks)
-- Source of truth for the model; used to rehydrate the agent on resume
messages (
  id, task_id, role, content_json, created_at
)

-- Append-only log of clean UI events per task
-- Source of truth for the frontend; enables history replay
-- Never contains raw tool blobs — always a translated, typed event
events (
  id, task_id, type, payload_json, created_at
)

-- Daily market briefings (auto-generated)
briefings (
  id, summary, market_snapshot_json, created_at
)

-- API response cache — keyed by (api, ticker, endpoint)
api_cache (
  id, cache_key, response_json, cached_at
)
```

## UI Pages

### `/` — Dashboard
- Today's market snapshot (indices + % change)
- Your portfolio P&L summary
- Auto-generated morning briefing card
- Quick watchlist overview

### `/research` — Agent Chat + Playground
- Chat interface to ask any question
- **Tool call inspector panel** — shows every MCP tool call, args, and response
- Research history (saved to PostgreSQL)

### `/portfolio` — Portfolio Manager
- Add/edit positions
- Manage watchlist + price targets
- Historical P&L chart

### `/briefings` — Saved Briefings
- Daily briefings archive
- Browse past research reports

## Key Demo Flows

**1. Stock Research**
> "Research Tesla for me"
→ Agent calls: quote + news + insider trades + sector + macro calendar
→ Synthesises a structured research note
→ Tool inspector shows every step

**2. Portfolio Risk Check**
> "Which of my holdings are most exposed to tomorrow's Fed decision?"
→ Agent calls: watchlist + quotes for each + macro calendar + news search
→ Ranks holdings by risk with reasoning

**3. Morning Briefing**
> "Give me today's market briefing"
→ Agent calls: sector performance + top movers + macro events + portfolio snapshot
→ Generates a personalised daily summary

**4. Fundamental Deep Dive**
> "Is NVDA expensive right now?"
→ Agent calls: quote + financials (P/E, revenue growth, margins) + sector performance
→ Answers with valuation context, not just price movement

**5. Peer Comparison**
> "How does NVDA compare to its peers?"
→ Agent calls: `get_peers("NVDA")` → loops over each peer: quote + financials
→ Builds a comparison table of P/E, revenue growth, margins across AMD, INTC, AVGO etc.

## UI Event Schema

The agent produces two parallel streams — never one:

- **Model-facing** (`messages` table): raw `tool_use` / `tool_result` blocks. Internal only. Never sent to the browser.
- **Frontend-facing** (`events` table): clean, typed events. What the activity feed renders.

Every step of the agent is visible — tool calls with their arguments, responses, and LLM reasoning turns:

```jsonc
{ "type": "task_status",  "status": "running" }

// LLM decides what to do next
{ "type": "llm_thinking", "label": "Planning research approach..." }

// Tool is called — name + exact args the model passed
{ "type": "tool_call",    "tool": "get_stock_quote", "args": { "ticker": "NVDA" } }

// Tool returns — human-readable summary + collapsible raw JSON
{ "type": "tool_result",  "tool": "get_stock_quote", "summary": "NVDA $208.64 (+1.73%)",
                           "raw": { "current": 208.64, "change_pct": "1.73%", ... } }

{ "type": "llm_thinking", "label": "Fetching recent news..." }
{ "type": "tool_call",    "tool": "get_company_news", "args": { "ticker": "NVDA", "days": 7 } }
{ "type": "tool_result",  "tool": "get_company_news", "summary": "250 articles — top: 'Naver Taps Nvidia...'",
                           "raw": [ ... ] }

{ "type": "llm_thinking", "label": "Fetching fundamentals..." }
{ "type": "tool_call",    "tool": "get_company_financials", "args": { "ticker": "NVDA" } }
{ "type": "tool_result",  "tool": "get_company_financials", "summary": "Revenue $81.6B, EPS beat +5.6%",
                           "raw": { ... } }

{ "type": "llm_thinking", "label": "Synthesising analysis..." }

{ "type": "task_status",  "status": "done" }
{ "type": "final_message","text": "NVDA is trading at a premium relative to..." }
```

### Event → UI rendering

| Event | UI behaviour |
|-------|-------------|
| `task_status: running` | Show spinner + "Agent working..." badge |
| `llm_thinking` | Animated pulse row — "🤔 Planning research approach..." |
| `tool_call` | Collapsed row — tool name + args chip (e.g. `get_stock_quote("NVDA")`) |
| `tool_result` | Attached below the call — summary line, expand toggle reveals raw JSON |
| `task_status: done / error` | Replace spinner with green tick or red error badge |
| `final_message` | Full prose answer rendered below the activity feed |

`tool_call` + `tool_result` are always paired and rendered as a single expandable block. The user sees the tool name and a one-line summary by default; clicking expands to show the full raw response.

`task_status` is the first and second-to-last event emitted. The UI derives current status by reading the most recent `task_status` event — no separate state needed.

SSE streams new events live; on page load the client replays history from `GET /api/tasks/:id/events` first, then subscribes to the live stream.

**Determinism rule:** all numbers shown to the user (prices, multiples, peer averages) are computed from real tool results. The model narrates them — it is never the source of the numbers themselves.

## Why This Showcases MCP

- The agent **decides which tools to call** and in what order — not hardcoded
- Each tool is a **separate, typed MCP tool** with a defined schema
- The playground **makes the agent's reasoning visible** — every tool call shown
- Combines **public APIs + private PostgreSQL data** — something plain LLM search can't do
- Provider-agnostic — swap Gemini for Claude with one import change

## Portfolio Relevance

Targets roles that require:
- MCP / agentic framework experience (DELLI explicitly named MCP)
- LLM integration into production systems
- Full-stack TypeScript + Next.js + PostgreSQL
- B2B SaaS product thinking

## Implementation Order

### Phase 1 — Validate External APIs (scripts only, no app) ✅
Get real data flowing before building anything else. Throwaway scripts, log raw responses.

1. ✅ **Finnhub** — `GET /quote` + `GET /company-news` + sector ETFs
2. ✅ **Alpha Vantage** — `INCOME_STATEMENT` + `BALANCE_SHEET` + `EARNINGS` (SECTOR is premium-only)
3. ✅ **SEC EDGAR** — `submissions/{CIK}` for Form 4 insider trades
4. ✅ **Yahoo Finance RSS** — stock news + market headlines
5. ✅ **Sanity check** — rate limits confirmed, paywalled endpoints identified, caching strategy written

### Phase 2 — Agent Spike (no UI, plain text output) ✅
Validate that the agentic loop actually works — model decides which tools to call, in what order — before building any UI. No persistence, no streaming.

6. ✅ **Next.js 15 scaffold** — App Router, TypeScript, Tailwind, `src/` layout
7. ✅ **3 AI SDK inline tools** (not MCP server yet — that is Phase 3):
   - `get_stock_quote` — Finnhub `/quote`
   - `get_company_news` — Finnhub `/company-news`
   - `get_company_financials` — Alpha Vantage `INCOME_STATEMENT` + `EARNINGS` + `BALANCE_SHEET` (sequential, 1.2s delay between calls)
8. ✅ **Agent route** `POST /api/agent` — Vercel AI SDK v6 + Groq Llama 3.3 70B (Gemini free tier had quota issues); logs every tool call and result to server console
9. ✅ **Spike validated** — asked *"Should I be worried about my NVDA position?"*, model autonomously chained: `get_stock_quote` → `get_company_news` → `get_company_financials` → final answer using real live data

**Learnings from Phase 2:**
- Gemini free tier (`GOOGLE_AI_STUDIO_API_KEY`) has quota 0 unless the Google Cloud project has the Generative Language API explicitly enabled — switched to Groq (free, no credit card, 14,400 req/day)
- AI SDK v6 breaking changes vs v4: `parameters` → `inputSchema: zodSchema(...)`, `maxSteps` → `stopWhen: stepCountIs(n)`, `result.result` → `result.output` on tool results
- Tools defined as AI SDK inline tools are **not** MCP — they live in the same Next.js process and are called directly by the SDK. MCP is a separate server process that speaks the Model Context Protocol. The MCP server is still to be built in Phase 3.
- The Vercel AI SDK manages the agent loop (call LLM → detect tool_use → run execute() → feed result back → repeat). Without it you'd write that loop manually.

### Phase 3 — Data Layer + Full Toolset + MCP Server
10. ✅ Full PostgreSQL schema: `positions`, `watchlist`, `tasks`, `messages`, `events`, `api_cache`, `briefings` — `db/schema.sql`, run via `npm run db:migrate`. Dedicated local database `market_pulse` (separate from other side projects sharing the same Postgres instance on `localhost:5433`)
11. ✅ Seed data — mock portfolio positions (NVDA, AAPL, TSLA) + watchlist (AMD, MSFT, PLTR) — `db/seed.sql`, run via `npm run db:seed`
12. ✅ MCP server (`src/mcp/server.ts`) using `@modelcontextprotocol/sdk` — all 10 tools exposed over stdio MCP protocol:
    - Shared data layer (`src/lib/data/*.ts`) — plain async fetch/query functions, no AI SDK or framework dependency, used by both the MCP server and the Phase 2 inline tools
    - `get_portfolio_position` / `get_watchlist` — query the new `positions` / `watchlist` tables
    - `get_sector_performance` (Finnhub SPDR ETFs), `get_macro_calendar_today` (Yahoo RSS, filtered for macro keywords), `get_insider_trades` (SEC EDGAR Form 4, ticker→CIK map cached per-process), `search_news` (Finnhub general news filtered by keyword), `get_peers` (Finnhub peers)
    - Run standalone: `npm run mcp:server`. Test: `npm run test:mcp` (spawns the server over stdio, calls all 10 tools — `get_company_financials` skipped by default to conserve the 25/day Alpha Vantage quota)
    - Also verified live in Claude Desktop (stdio `mcpServers` config pointing at `node_modules/tsx/dist/cli.mjs src/mcp/server.ts`) — all 10 tools discoverable and callable
13. ✅ Agent route (`src/app/api/agent/route.ts`) connects to the MCP server via `@ai-sdk/mcp`'s `createMCPClient` + `Experimental_StdioMCPTransport` (spawns `tsx src/mcp/server.ts`), instead of inline tool definitions
    - MCP client is a lazy singleton on `globalThis` — one subprocess reused across requests, not respawned per request
    - `mcpClient.tools()` auto-converts all 10 MCP tools into AI SDK tools — no manual tool wiring needed
    - System prompt updated: model now checks `get_portfolio_position` first for "my" holdings questions
    - Re-validated the NVDA spike question — model now autonomously calls `get_portfolio_position` (real DB: 50 shares @ $120) → `get_stock_quote` → `get_company_news` → synthesised answer
    - Removed `src/lib/tools/` (Phase 2 inline AI SDK tools) — fully superseded by the MCP server

### Phase 4 — Streaming + Activity Feed UI ✅
14. ✅ `/api/agent` rewritten with `streamText` + `fullStream` — creates a `tasks` row per question, persists every `task_status`, `llm_thinking`, `tool_call`, `tool_result`, `final_message` event to the `events` table via `src/lib/db-tasks.ts`, and persists the model-facing conversation to `messages` via `result.response` once the run finishes
    - `src/lib/events/format.ts` — unwraps raw MCP `CallToolResult` output (`parseToolOutput`), maps tool names to friendly thinking labels (`thinkingLabelForTool`), and produces per-tool one-line summaries (`summarizeToolResult`)
15. ✅ SSE streaming — `/api/agent` returns `text/event-stream`, writing `data: {...}\n\n` for each event as it's persisted; history replay via `GET /api/tasks/[id]/events` (`src/lib/db-tasks.ts#getEventsForTask`)
16. ✅ Activity feed component (`src/components/activity-feed.tsx`) — renders every agent step in order:
    - `llm_thinking` → pulse row (animates while the task is running)
    - `tool_call` + `tool_result` → paired into one expandable block (summary + raw JSON toggle), matched by `toolCallId`
    - `task_status` → running / done / error badge at the top of the feed
    - `final_message` → prose answer
17. ✅ `/research` chat page (`src/app/research/page.tsx`) — text input posts to `/api/agent`, reads the SSE stream client-side and renders the activity feed live for each question
    - Verified end-to-end: "Should I be worried about my NVDA position?" streamed `task_status(running)` → `llm_thinking` → 3x paired `tool_call`/`tool_result` (portfolio position, quote, news) → `final_message` → `task_status(done)`; all rows landed correctly in `tasks`/`events`/`messages`

### Phase 5 — Dashboard + Polish
18. `/` dashboard — portfolio P&L, sector snapshot, morning briefing card
19. ✅ `/portfolio` — add/edit/delete positions and watchlist
    - `src/lib/db-portfolio.ts` — CRUD queries against `positions` / `watchlist`
    - `GET/POST /api/positions`, `PATCH/DELETE /api/positions/[id]`
    - `GET/POST /api/watchlist`, `PATCH/DELETE /api/watchlist/[id]`
    - `/portfolio` page — editable tables with inline save + add forms for both positions and watchlist
    - Top nav (`src/app/layout.tsx`) added to switch between Dashboard / Research / Portfolio
20. `/briefings` — saved briefings archive
21. Deploy to Vercel
