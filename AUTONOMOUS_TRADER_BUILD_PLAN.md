# Build Plan — Autonomous Multi-Agent Paper Trader

**Status:** LIVE — Phases A, B, C, C.5, D ✅ done · Phase E ⏳ deployed & autonomous (https://market-pulse-agent-navy.vercel.app), dashboard/README pending · Alpaca paper trading live (a real fill placed)
**Builds on:** the existing `market-pulse-agent` (agent loop + 10 MCP tools + Postgres + streaming activity-feed UI, Phases 1–5 in `README.md`)
**Goal:** evolve the one-shot research agent into an **autonomous, multi-agent system** that — once given a mandate — runs itself on a schedule against an **Alpaca paper account** (no human in the loop per run), grounding decisions in **RAG over filings + its own past decisions**, behind **risk guardrails**.

This is an **AI-engineering portfolio artifact**, not a money-making bot. We sell the *architecture*, never the P&L. Everything runs on **free LLM tiers** — no Claude Pro / paid API required for the app runtime.

---

## 1. What we're building (one paragraph)

A TradingAgents-style "trading firm" of specialized LLM agents — analysts → a bull/bear debate → a trader → a risk manager — ported to **TypeScript / Next.js / Vercel AI SDK / MCP / Postgres+pgvector**. A cron-triggered background worker replaces the human prompt, so the system reasons, decides, passes a risk gate, places **paper** trades on Alpaca, and logs every decision with its rationale. The streaming activity feed becomes a monitoring dashboard you can interrogate.

## 2. What already exists (do not rebuild)

- The agent loop: `streamText` + `stopWhen: stepCountIs(15)`, MCP tools auto-discovered (`src/app/api/agent/route.ts`).
- 10 MCP tools over stdio (`src/mcp/server.ts`) + shared data layer (`src/lib/data/*`).
- Postgres schema: `positions`, `watchlist`, `tasks`, `messages`, `events`, `api_cache`, `briefings` (local instance `market_pulse` on `localhost:5433`).
- SSE streaming + activity-feed UI with history replay (`src/components/activity-feed.tsx`, `/research`).
- LLM: Groq Llama 3.3 70B (free tier), provider-swappable in one import.

## 3. LLM / cost setup (free-tier first)

The constraint is **tokens-per-day**, not dollars. Multi-agent runs make ~8–12 LLM calls each.

- **Generation (agents):** Groq (primary, already wired) + **Mistral** (~1B tokens/month free) as high-volume fallback. **Model-tier:** Llama 3.1 **8B** for the many analyst/debate sub-calls, **70B** only for the final trade decision.
- **Embeddings (RAG):** **local Transformers.js** (`all-MiniLM-L6-v2`) — $0, offline, no quota — or **Cohere Embed 4** free tier. Groq has no embeddings.
- **Avoid** expiring trial-credit providers (xAI, AI21, Nebius, DeepSeek, Nscale) for the always-on cron; fine for ad-hoc testing.
- Provider swap = one-line import change via the Vercel AI SDK.

## 4. Cross-cutting principles (keep it a senior artifact)

- **Determinism for decision-critical data.** All prices, indicators, and position sizes come from tools/code; the model reasons and narrates but is never the source of a number.
- **Guardrails on write-actions.** Only `place_paper_trade` writes; it is gated by position-size and daily-trade caps and must be approved by the risk step.
- **Paper only.** No real-money execution, ever, in this project.
- **Two event schemas.** Model-facing (`messages`) vs clean UI events (`events`) — already in place; keep it.
- **Legibility.** Every agent turn streams to the feed so the reasoning is visible, not a spinner.

---

## 5. Phases (each independently shippable)

### Phase A — RAG over filings  ✅ DONE  *(closes the biggest skills gap first)*
Adds embeddings + vector search; reused by every later phase.

1. ✅ Dedicated **pgvector** Postgres container (`market-pulse-postgres`, `pgvector/pgvector:pg16`, port **5434**) — the shared `learn-monorepo` Postgres (`postgres:16-alpine`) has no pgvector. `DATABASE_URL` repointed to 5434; base schema + seed migrated over. New table `filing_chunks` (`db/rag-schema.sql`): `vector(384)` + HNSW cosine index. Dedup by `(ticker, accession)` — re-ingest deletes old chunks then inserts (no stale-chunk poisoning).
2. ✅ Embedding module (`src/lib/embeddings.ts`) — **local Transformers.js** (`@xenova/transformers`, `all-MiniLM-L6-v2`, 384-dim, mean-pooled + L2-normalized). `embedDocuments` (RETRIEVAL_DOCUMENT) for ingestion, `embedQuery` (RETRIEVAL_QUERY) for search.
3. ✅ Ingestion script (`scripts/ingest-filings.ts`, `npm run ingest:filings -- NVDA`) — resolve CIK → latest 10-K → fetch primary doc → strip HTML → extract Item 1A Risk Factors → chunk (~500 words, 50 overlap) → embed → upsert. NVDA ingested: 41 chunks.
4. ✅ MCP tool `search_filings(ticker, query)` (`src/lib/data/filings-search.ts` + registered in `src/mcp/server.ts`) — embed query → `1 - (embedding <=> $1::vector)` cosine rank, filtered by ticker → returns top-5 chunks with citations (source, section, filing date, url). Verified over stdio via `npm run test:mcp` (11 tools).
5. ✅ System prompt: added playbook 6 for qualitative/disclosure questions in `src/app/api/agent/route.ts`.
6. ✅ **Verified end-to-end:** *"What does NVDA disclose about its China export-control risk?"* → agent autonomously called `search_filings` (top similarity 0.57) → grounded answer citing real 10-K disclosures (export controls, downstream restrictions, China data-center market).

**Learnings (Phase A):**
- **Google embeddings unusable here:** `text-embedding-004` is gone for this key (only `gemini-embedding-001` available); a 44-chunk batch hit a 429 quota error. Confirms the README's quota note → switched to local embeddings (also better for an unattended cron: no external quota).
- **Old macOS (Darwin 21.6) breaks `@huggingface/transformers@4`** — its `onnxruntime-node` needs a newer `libc++` (`__libcpp_verbose_abort` missing). Use **`@xenova/transformers@2.17.2`** (bundles `onnxruntime-node@1.14.0`), which works.
- **`tsx` compiles `.ts` scripts as CJS** (no `"type":"module"`) → no top-level `await`; use static imports + a `main()`. Modules read env lazily so `process.loadEnvFile()` still applies.
- **Filing section extraction:** "Item 1A. Risk Factors" appears in the TOC and as MD&A cross-references; take the **longest span** from a start header to the next "Item 1B. Unresolved Staff Comments" to isolate the real section.
- **Dev server runs on :3001** locally (the `learn-monorepo-web` container holds :3000).
- **Demonstrates:** RAG, embeddings, vector search, pgvector.

### Phase B — Multi-agent firm  ✅ DONE  *(the architecture upgrade)*
Orchestrated roles (TradingAgents pattern) reusing the existing MCP tools.

1. ✅ Roles, each a scoped `generateText` call with its own system prompt + tool subset (`src/lib/agents/firm.ts`):
   - **Fundamentals Analyst** — `get_company_financials`, `get_stock_quote`, `search_filings` (RAG).
   - **News & Sentiment Analyst** — `get_company_news`, `search_news`, `get_insider_trades`.
   - **Market Context Analyst** — `get_stock_quote`, `get_sector_performance`, `get_macro_calendar_today`.
   - **Bull** vs **Bear** researchers — one-round debate over the combined analyst findings (no tools).
   - **Trader** — proposes `RECOMMENDATION: BUY|SELL|HOLD | CONVICTION: …`.
   - **Risk Manager** (gate) — `DECISION: APPROVE|REJECT | FINAL: BUY|SELL|HOLD`; the FINAL is parsed as the firm's action.
2. ✅ Orchestrator `runFirm(ticker, tools, emit)` sequences roles; real current position (`getPortfolioPositionData`) injected as context (not LLM-derived).
3. ✅ Shared MCP client extracted to `src/lib/mcp-client.ts` (`getMcpTools()`) — one subprocess shared by the agent route and the firm; agent route refactored to use it.
4. ✅ New `POST /api/firm` SSE route + `/firm` page; new `agent_message` event type renders each role as a labeled card in the existing activity feed (nav link added).
5. ✅ **Verified end-to-end** on NVDA: 3 analysts (10 tool calls incl. `search_filings`) → bull/bear debate → trader `BUY` → risk `APPROVE/BUY`; final decision parsed = **BUY**, with the real 50-share position used as context. Agent route + `npm run test:rag` still green after refactor.

**Learnings (Phase B):**
- **8B (`llama-3.1-8b-instant`) is unreliable at multi-tool calling on Groq** ("Failed to call a function"). Tiering adjusted: **tool-using analysts + decision roles use 70B**; only the no-tool bull/bear debaters use 8B. Still tiered, but reliability-first.
- **Resilience:** each analyst/debater is wrapped in try/catch — a transient Groq error degrades that role gracefully ("unavailable this run") instead of aborting the whole firm. Trader/risk failures still propagate (they're critical).
- **Tool calls emitted post-hoc** from `result.steps` after each role's `generateText` completes (not token-streamed) — progressive unfolding across roles is enough for the demo; per-token streaming can come later.
- **Demonstrates:** multi-agent systems, multi-step LLM workflows, planning, a risk/approval gate, model-tiering for cost.

### Phase C — Memory & reflection  ✅ DONE
Past decisions + how they turned out feed future runs (TradingAgents decision-log + FinMem reflection).

1. ✅ `decisions` table (`db/memory-schema.sql`, `npm run db:migrate:memory`): `id, ticker, action, approved, conviction, qty, price_at, rationale, snapshot_json, embedding vector(384), decided_at, realized_return, reviewed_at`. Two indexes: `(ticker, decided_at DESC)` for own-history recall + HNSW cosine on `embedding` for semantic recall.
2. ✅ Data layer `src/lib/data/decisions.ts` — `recordDecision` (embeds the rationale via the Phase A stack, best-effort), `getRecentDecisions(ticker)`, `searchSimilarDecisions(queryText, k, excludeTicker)`, `formatPriorDecisions` (compact prompt block incl. realized outcome), `reviewDecisions` (backfills realized return from a live quote, idempotent).
3. ✅ Wired into the firm (`src/lib/agents/firm.ts`): a memory-recall step after the debate pulls the ticker's own recent decisions + semantically-similar setups on *other* tickers, emits a **Memory** card, and injects the block into both the trader and risk prompts. After the gate, the decision is logged with a **deterministic** `price_at` quote (per the determinism rule) + parsed conviction.
4. ✅ Semantic recall (RAG-as-memory): decision rationales embedded into pgvector; `searchSimilarDecisions` surfaces analogous past setups across tickers.
5. ✅ Reflection job `scripts/review-decisions.ts` (`npm run review:decisions`) backfills realized returns so outcomes feed the next run's prompt.
6. ✅ **Verified end-to-end** on NVDA: run 1 → no prior memory, logs decision #9 BUY/high @ $207.41 → `review:decisions` scores it (+0%) → run 2 recalls #9 *and its outcome* and the trader explicitly downgrades to **HOLD** ("the firm's recent buy call on NVDA at $207.41 with high conviction… has resulted in no price movement"), risk APPROVEs HOLD. Smoke test `npm run test:memory` (10/10) covers record→recall→semantic→format→review with no LLM calls.

**Learnings (Phase C):**
- **Memory changes behaviour, observably.** With nothing else changed between runs, recall of a flat prior BUY flipped the firm BUY→HOLD — the cleanest possible demo of reflection. Worth screen-recording for the portfolio.
- **Determinism rule applies to the return basis too:** `price_at` is fetched in code at decision time (not LLM-stated), so realized return is auditable.
- **Embedding is best-effort, logging is not:** `recordDecision` swallows embedding failures (semantic recall is a nice-to-have) but always writes the row — the decision log must never be lost to a quota/CPU hiccup.
- **Reused the Phase A embedding stack wholesale** (local `all-MiniLM-L6-v2`, 384-dim, same `toVectorLiteral`/HNSW-cosine pattern) — RAG infra paid off a second time exactly as the plan predicted.
- **`reviewDecisions` is cron-ready** (idempotent, quote-cached per ticker) → slots straight into Phase D's scheduler.
- **Demonstrates:** agent memory, reflection/self-improvement, RAG-as-memory.

### Phase C.5 — Quota-aware LLM retry (resilience hardening)  ✅ DONE  *(prereq for unattended Phase D)*
Groq intermittently returns "Failed to call a function" on tool-calling — fine when a human can re-ask, fatal for an unattended cron. Added a shared, **free-tier-aware** retry layer.

1. ✅ `src/lib/llm.ts` — single Groq client + `MODELS` (FAST/SMART tiering moved here). `classifyLlmError` + `planRetry` + `withLlmRetry`. **Quota guards:** retries ONLY transient errors (`Failed to call a function`, 5xx, brief per-minute 429, network); **never** retries deterministic ones (400/401) or **daily-cap** 429s (`per day`/TPD/RPD) — a re-attempt can't fix those and just burns the day's budget. Attempts capped at 3 (1+2). If the provider asks for a wait longer than `maxDelayMs` (a daily cap disguised as Retry-After), it **fails fast** instead of blocking. Per-run usage counter (`getLlmUsage`).
2. ✅ Firm (`firm.ts`): every role's `generateText` wrapped in `withLlmRetry`; non-critical roles still degrade after retries are exhausted, critical roles (trader/risk) propagate. Emits an `llm_usage` event + logs `{calls, retries}` per run.
3. ✅ Agent route (`/api/agent`): streaming retry guarded by an `emittedContent` flag — safe to re-run the whole stream only while nothing has reached the client (the glitch reliably strikes at step 1); throws the **raw** provider error so the classifier can read status/body.
4. ✅ **Verified:** unit test `npm run test:retry` (13/13) covers the classify + quota-guard decisions with no network. Live: 3 agent runs + 1 firm run each auto-recovered a real `tool-call-glitch` (retry after ~0.5–1s) and finished `done`; firm reported `{calls:8, retries:1}`.

**Learnings (Phase C.5):**
- **On a free tier, retry ≠ free.** The interesting design isn't "retry on error" — it's *refusing* to retry: deterministic errors and daily caps are failed-fast so we don't spend the day's quota chasing an unwinnable call.
- **Distinguish per-minute vs per-day 429s.** A short `Retry-After` = brief burst (back off + retry); a long one = daily cap (give up). Parsed from headers and the message body ("try again in 2.5s").
- **Streaming retry needs a content guard.** You can only safely re-run a stream before any token has been emitted; after that, retry would duplicate output — so the agent route tracks `emittedContent`.

### Phase D — Autonomy + Alpaca paper execution  ⏳ IN PROGRESS — scaffolding done (dry-run), live Alpaca pending  *(the headline feature)*
Replace the human trigger; add the one guarded write-action. **Built keyless first**: everything runs in DRY-RUN until Alpaca keys are added — it sizes orders + applies every guard, then logs a would-be trade instead of submitting. Scope intentionally limited to **NVDA** for now (`TRADE_TICKERS`).

1. ⏳ Alpaca **paper** account + keys — *user to create later*; `.env` has commented `ALPACA_*` placeholders. Until set, `isAlpacaConfigured()` is false → dry-run.
2. ✅ Data layer (`src/lib/data/alpaca.ts`): `getAccount`, `getPositions`, `getPosition`, `submitMarketOrder` over the Alpaca paper REST API; dry-run returns a $100k mock account + flat positions so sizing/guards work with no keys.
3. ✅ The guarded write-action (`src/lib/agents/execute.ts`, `executeDecision`): **not** an LLM tool — a deterministic code function (per the determinism rule the LLM picks direction, code computes size). Guards: **(1)** only acts on a risk-**APPROVED** BUY/SELL (HOLD / rejected → skip), **(2)** **max trades/day** per ticker (`MAX_TRADES_PER_DAY`, counts dry-run), **(3)** **position size** capped at `MAX_POSITION_PCT` of equity (sized in code), + buying-power check. Every attempt logged to a new `trades` table (`db/exec-schema.sql`) with status `dry_run|submitted|skipped|rejected`.
4. ✅ Autonomous sweep (`src/lib/agents/sweep.ts`, `runWatchlistSweep`): for each `TRADE_TICKERS` ticker → `runFirm` (decision) → `executeDecision` (action), with a **daily LLM-call budget** (`DAILY_LLM_CALL_BUDGET`) so an unattended loop can't blow the free tier. `FirmDecision` now carries `decisionId` so trades link to decisions.
5. ✅ **Cron trigger** (`/api/cron/run-firm`): runs the sweep, persists every step as task events, returns a JSON summary; guarded by `CRON_SECRET` (Vercel Cron sends it automatically). `vercel.json` schedules it weekdays 13:30 UTC (~market open ET). `maxDuration=300`.
6. ✅ **Verified (dry-run):** `npm run test:exec` (11/11) proves all guards + sizing with no LLM (e.g. "would buy 16 AAPL @ $297, 5% cap"); `npm run run:sweep` ran the full autonomous path on NVDA with **no human prompt** → firm decided HOLD (memory-driven) → executor correctly skipped + logged the trade. **Remaining to close Phase D:** add Alpaca keys → flip to live → confirm a real paper order fills.
- **Demonstrates:** autonomous agents, no human in the loop, guardrails on autonomous writes, determinism on order sizing.

### Phase E — Observability dashboard + deploy  ⏳ IN PROGRESS — deployed & live; dashboard/README pending
1. ✅ Monitoring view: **`/activity` dashboard** — the decision log grouped by day (BUY/SELL/HOLD badges, conviction, price, realized return), each decision's resulting guarded trade, and an **expandable LLM execution log** per decision (reuses `ActivityFeed` over the run's events). Decisions are linked to their run via a new `decisions.task_id`; backed by `/api/decisions` (`getDecisionLog`, decisions LEFT JOIN latest trade). Nav link added. *(P&L view still TODO)*
2. ⏳ Chat-to-interrogate: "why did you buy NVDA yesterday?" (reuses the loop over `decisions`/`events`). *(not built yet)*
3. ✅ **Deployed to Vercel + Neon, autonomous cron live.** Live URL: **https://market-pulse-agent-navy.vercel.app**.
   - **Serverless refactors (required before deploy):** (a) MCP stdio subprocess → **in-process tools** (`src/lib/tools.ts`, AI SDK `tool()` over the same data layer); the app no longer spawns a subprocess. (b) Local Transformers.js embeddings are too heavy for a serverless bundle → **query-time `embedQuery` uses the hosted HF Inference API** (router endpoint, same `all-MiniLM-L6-v2`, 384-dim) when on Vercel (`VERCEL` env) / `USE_HOSTED_EMBEDDINGS`; `embedDocuments` stays local (ingestion is a local script). `@xenova/transformers` made a dynamic import + `serverExternalPackages` so it's never bundled.
   - **Neon**: `vector(384)` schema compatible as-is; ran all 4 migrations + seed + ingested NVDA's 10-K (41 chunks) into Neon. Verified the prod path (hosted query embeds retrieve from Neon, on-topic 0.647 vs off-topic 0.260).
   - **Cron**: `vercel.json` → `/api/cron/run-firm` at `30 13 * * 1-5` (weekdays ≈ market open), guarded by `CRON_SECRET`; `reviewDecisions()` folded into the sweep so realized returns refresh daily.
   - **Verified live (no human):** cron endpoint 401 without secret / 200 with it → ran the firm on NVDA in the cloud (7 LLM calls) → decided BUY → executor **skipped** on the position cap ("23 ≥ cap 23 shares", recognising the earlier paper fill) → decision + trade persisted to Neon. ~10s, no timeout.
4. ⏳ Rewrite `README.md` around the narrative: *autonomous multi-agent firm + RAG + memory + risk gate, live.* *(not done yet)*
- **Demonstrates:** production deploy, serverless-compatible architecture, full-stack ownership, the demo link for applications.

### Phase F — Stretch: durable / suspending tasks
1. `set_price_alert` suspending tool + event-driven resume (the plan in `agentic-stock-analysis-project-plan.md` §5).
2. Durable execution via **Inngest** so long-lived "watch" tasks survive restarts.
- **Demonstrates:** durable execution, long-horizon agents (the hardest 20%).

---

## 6. Skills → job-post mapping (why this lands the role)

| Acquisity-type requirement | Proven by |
|---|---|
| "Autonomous agents… planning, tool use, memory — real architecture, not API wrappers" | Phases B+C+D end-to-end |
| "Multi-agent systems" | Phase B (analyst → debate → trader → risk) |
| "RAG pipelines, embeddings, vector search, pgvector" | Phase A + Phase C memory |
| "Multi-step LLM workflows" | The agent loop + firm orchestration |
| "Next.js App Router, Postgres, Vercel, serverless" | Existing stack + Phase E deploy |
| "Ship fast without shipping garbage" | Guardrails, determinism rule, risk gate, durable runs |
| "Built something real with LLMs" | A deployed, autonomous system + live decision log to link |

---

## 7. Suggested order & effort

1. ✅ **Phase A (RAG)** — done. Highest keyword ROI, reused everywhere (incl. Phase C memory).
2. ✅ **Phase B (multi-agent)** — done. The visible "wow".
3. ✅ **Phase C (memory)** — done. Reflection demo (recall flipped a BUY→HOLD); `reviewDecisions` is cron-ready for D.
4. **Phase D (autonomy + Alpaca)** ← **next.** The headline; A/B/C in place. Needs a free Alpaca paper account + keys in `.env`.
5. **Phase E (deploy)** — make it linkable.
6. **Phase F (durable)** — only if time; the *plan doc* alone already proves you understand it.

---

## 8. References (GitHub + sources)

**Architecture blueprints (study, port the patterns — do not clone; they need paid API keys & are Python/LangGraph):**
- TradingAgents — multi-agent firm (analyst → bull/bear debate → trader → risk → portfolio mgr), decision-log memory, LangGraph checkpointing. *The primary blueprint.*
  - Repo: https://github.com/TauricResearch/TradingAgents
  - Paper: https://arxiv.org/pdf/2412.20138
- TradingGoose — variant for individual analysis + portfolio mgmt: https://github.com/TradingGoose/TradingGoose.github.io
- FinMem — layered memory + reflection concept (dated: Python 3.10, ada-002; take the *idea* only): https://github.com/pipiku915/FinMem-LLM-StockTrading

**Platform / patterns:**
- HKUDS/AI-Trader — agent-native social trading platform (19.7k★, very active). Steal the **service/worker separation** for autonomy; optionally a public demo surface. Not a blueprint to clone: https://github.com/HKUDS/AI-Trader
- HKUDS/Vibe-Trading — multi-provider research/simulation agent: https://github.com/HKUDS/Vibe-Trading

**Curated lists / papers:**
- awesome-ai-in-finance: https://github.com/georgezouq/awesome-ai-in-finance
- Awesome-LLM-Quantitative-Trading-Papers: https://github.com/Tom-roujiang/Awesome-LLM-Quantitative-Trading-Papers

**Free LLM APIs (runtime providers — sustainable, permanently-free tiers):**
- awesome-free-llm-apis: https://github.com/mnfst/awesome-free-llm-apis
- Groq (primary, fast, free): https://console.groq.com
- Mistral (~1B tokens/month free, fallback): https://console.mistral.ai
- Cohere Embed (free embeddings option): https://cohere.com
- Transformers.js (local embeddings, $0/offline): https://github.com/huggingface/transformers.js

**Infra:**
- Alpaca paper trading API: https://docs.alpaca.markets
- pgvector: https://github.com/pgvector/pgvector
- Vercel AI SDK: https://sdk.vercel.ai
- Vercel Cron: https://vercel.com/docs/cron-jobs
- Inngest (durable execution, Phase F): https://www.inngest.com
