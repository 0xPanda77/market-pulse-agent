# Autonomous Multi-Agent Paper Trader — Architecture & Flow

This document explains **how the whole system fits together** and **what runs automatically vs. what a human does once**. Pair it with `AUTONOMOUS_TRADER_BUILD_PLAN.md` (the phased build) and `agentic-stock-analysis-project-plan.md` (the deeper design).

---

## 1. What "autonomous" means here

The human defines the **playing field once**; the AI **decides and trades within it, unattended**, on a schedule. The AI does **not** roam the whole market picking stocks from nothing, and the human **never** records trades by hand.

| Layer | Who | When |
|---|---|---|
| **Universe** — which tickers to consider | 👤 Human (watchlist) | once, at setup |
| **Strategy bias + risk limits** (the "mandate") | 👤 Human | once, at setup |
| **Trigger** — when a run happens | ⏰ Cron | automatic, recurring |
| **Decision** — buy / sell / hold + size | 🤖 AI firm | every run |
| **Execution** — place the paper order | 🤖 → Alpaca | every run, behind risk gate |
| **Holdings + fill price + date** | 🏦 Alpaca (source of truth) | recorded automatically |

**Key consequence:** the human never says *"I bought NVDA at $208 on Tuesday."* The agent places the order, **Alpaca sets the actual fill price and timestamp**, and the agent reads it back next run via `get_positions`.

---

## 2. The human's one-time setup (the "mandate")

Done once. After this, no human action is needed per run.

1. **Watchlist** — the candidate universe, e.g. `AAPL, NVDA, MSFT, TSLA`. (Reuses the existing `watchlist` table.)
2. **Strategy bias** — e.g. *"momentum + earnings reactions, medium risk."*
3. **Risk limits** — max % per position, max trades/day, minimum cash floor.

> Note: in this autonomous version, **Alpaca is the source of truth for holdings**. The old manually-seeded `positions` table becomes just a mirror/cache of Alpaca (or is retired).

---

## 3. High-level architecture

```
┌────────────────────────────────────────────────────────────────────────────────┐
│  ONE-TIME SETUP (human)                                                           │
│   👤 watchlist + strategy bias + risk limits  ──writes──►  DB (mandate)           │
└────────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────────────┐
│  TRIGGERS                                                                          │
│   ⏰ Vercel Cron  ──"run the mandate"──────────────┐   (PRIMARY: autonomous)       │
│   👤 Human chat  ──"Research TSLA" / "why did you ─┤   (SIDE DOOR: research /       │
│                     buy NVDA?"                      │    interrogate past runs)     │
└─────────────────────────────────────────────────────┼──────────────────────────────┘
                                                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│  FRONTEND — Next.js (React + Tailwind + shadcn/ui)                                 │
│   /dashboard → positions, P&L, decision log w/ reasoning                           │
│   /research  → chat + live Activity Feed (ask / interrogate)                       │
│                         ▲  SSE (live events)  +  REST (history replay)             │
└─────────────────────────┼──────────────────────────────────────────────────────────┘
                          ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│  BACKEND — Next.js API route / background worker                                   │
│   ┌──────────────────────────────────────────────────────────────────────────┐   │
│   │ ORCHESTRATOR (plain TypeScript — Vercel AI SDK, no LangChain)              │   │
│   │ loads mandate → runs the firm per ticker → persists state → emits events  │   │
│   └───────────────────────────────┬──────────────────────────────────────────┘   │
│                                    ▼                                               │
│   ┌────────────────────────  THE AGENT FIRM (sub-agents)  ───────────────────┐    │
│   │  ① ANALYSTS (8B)            ② DEBATE (8B)         ③ TRADER (70B)          │    │
│   │   • Fundamentals ─┐          🐂 Bull ─┐            proposes action+size   │    │
│   │   • News/Sentiment┼─findings─►        ┼─transcript─►        │             │    │
│   │   • Technical    ─┘          🐻 Bear ─┘                     ▼             │    │
│   │                                              ④ RISK MANAGER (gate)        │    │
│   │                                                 vs limits → ✓ approve     │    │
│   └───────────┬───────────────────────────┬─────────────────────┬────────────┘    │
│        tool calls                    LLM calls            read/write state          │
└───────────────┼───────────────────────────┼──────────────────────┼─────────────────┘
                ▼                            ▼                      ▼
┌────────────────────────┐  ┌────────────────────────┐  ┌──────────────────────────┐
│  MCP TOOL LAYER         │  │  LLM PROVIDERS (free)   │  │  DATABASE (Postgres +     │
│  read: get_stock_quote, │  │  Groq 8B/70B + Mistral  │  │  pgvector)                │
│   news, financials,     │  │   via Vercel AI SDK     │  │  watchlist (mandate)      │
│   insider, sector...    │  └────────────────────────┘  │  tasks / messages         │
│  RAG:  search_filings ──┼──┐                            │  events (UI feed)         │
│  write: place_paper_    │  │ ┌────────────────────────┐ │  decisions (memory +      │
│   trade (guarded) ──────┼┐ │ │ EMBEDDINGS (free)      │ │   realized return)        │
└──────────┬──────────────┘│ │ │ Transformers.js local  │ │  ┌─────────────────────┐  │
           │ HTTP          │ │ │  (or Cohere)           ├─┼─►│ filing_chunks       │  │
           ▼               │ │ └────────────────────────┘ │  │  vector(384) cosine │  │
┌────────────────────────┐ │ │                            │  └─────────────────────┘  │
│ MARKET DATA APIs (free) │ │ │                            └──────────────────────────┘
│ Finnhub / EDGAR / Yahoo │ │ │                                       ▲ ingest (offline)
│ / Alpha Vantage         │ │ │                            ┌──────────┴───────────────┐
└────────────────────────┘ │ └──paper orders──►┌───────────┐│ INGESTION: scripts/      │
                           └─────────────────► │  ALPACA   ││ ingest-filings           │
                            get_positions ◄────│  (paper)  ││ EDGAR 10-K/10-Q → chunk  │
                            (source of truth)  └───────────┘│ → embed → filing_chunks  │
                                                            └──────────────────────────┘
```

---

## 4. The recurring autonomous flow (the main loop)

Runs on the cron schedule — **no human involved**:

1. **⏰ Cron fires** (e.g. market open + a few intervals) → hits an internal endpoint.
2. **Orchestrator** loads the **mandate** (watchlist + strategy + limits) and current **Alpaca positions**; opens a `tasks` row.
3. **For each ticker** in the watchlist, run the firm:
   - **① Analysts** (cheap 8B) call read-tools (quote, news, financials) + **`search_filings`** (RAG → pgvector) to gather grounded facts.
   - **② Bull vs Bear** debate the findings (1–2 rounds).
   - **③ Trader** (70B) proposes an action + size; pulls **`decisions`** memory ("how did past calls on this ticker go?").
   - **④ Risk manager** checks the proposal against limits + current holdings → approve / reject.
4. On approval → **`place_paper_trade`** sends a **paper** order to **Alpaca**; Alpaca fills it at market price and records qty/price/time.
5. Write the decision + rationale to **`decisions`**; stream every step to the **dashboard** via SSE.
6. Done. Next cron tick repeats — the agent reads back its own Alpaca positions and prior decisions, so it **compounds context over time**.

---

## 5. The human "side door" (optional, not required per run)

The same firm is reachable on demand via `/research`:

- **Research** — *"Should I be worried about my NVDA position?"*, *"Research Tesla."* (Works today, no autonomy needed.)
- **Interrogate** — *"Why did you buy NVDA yesterday?"* (Meaningful once the cron has traded — reads back the `decisions` log.)

Both reuse the **identical orchestrator + firm**. Autonomy is just *the cron triggering it instead of a human, with a mandate instead of a question.*

---

## 6. Who owns what (no human bookkeeping)

| Concern | Owner |
|---|---|
| Which tickers to consider | 👤 Human watchlist (one-time) |
| Strategy + risk limits | 👤 Human mandate (one-time) |
| When to run | ⏰ Cron |
| Buy/sell/hold + size | 🤖 AI firm |
| Order execution + **fill price + date** | 🏦 Alpaca |
| Current holdings + cost basis | 🏦 Alpaca (agent reads via `get_positions`) |
| Decision rationale + history | 🗄️ `decisions` table |
| Grounding facts (qualitative) | 🗄️ `filing_chunks` via RAG |

---

## 7. Design guarantees

- **Determinism** — every price/figure comes from a tool or Alpaca; the model reasons and narrates, never invents numbers.
- **Guardrails** — only `place_paper_trade` writes outward, and only after the risk gate approves vs. the mandate's limits.
- **Paper only** — no real money, ever.
- **Legibility** — every sub-agent turn streams to the feed; the dashboard shows *what* it did and *why*.
- **Free-tier** — Groq + Mistral for generation, local embeddings for RAG; sustainable on a cron without paid API.
