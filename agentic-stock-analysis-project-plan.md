# Technical Project Plan — Agentic Stock-Analysis Assistant

**Status:** Draft v1
**Domain example:** Equity research / stock analysis
**Note on generality:** The architecture below is domain-agnostic. Swap the tool layer (tickers → suppliers, market data → procurement APIs) and the same skeleton serves procurement, ops, support, or any agentic workflow product.

---

## 1. Summary

We are building an AI agent that performs equity analysis on demand and on a schedule. A user asks a plain-language question ("Is NVIDIA overvalued versus its peers?"); the agent plans its own approach, gathers live data through tools, reasons over the results, and returns a structured, legible analysis with charts, comparison tables, and a written rationale. It can also run as a long-lived task — watching a position and alerting on conditions, or re-running an analysis on a schedule.

The product is positioned as **analysis and data tooling, not personalized investment advice**. The human remains the decision-maker; any irreversible action (e.g. placing a trade) is gated behind explicit human confirmation. This positioning is both a trust requirement and a design constraint that shapes the architecture (see §9).

---

## 2. Goals and non-goals

### Goals
- Answer open-ended analytical questions by autonomously chaining multiple data lookups and computations.
- Make the agent's work **legible**: stream each step to the UI so the user sees reasoning unfold, not a spinner.
- Support **long-running tasks** (watches, scheduled re-analysis) that survive process restarts and span hours or days.
- Keep all decision-critical numbers **deterministic and auditable** — derived in code from real tool results, never invented by the model.
- Keep a human in the loop on any irreversible action.

### Non-goals (for v1)
- Executing trades autonomously. (A `propose_trade` tool may surface a draft behind a confirmation gate, but execution is out of scope for v1.)
- Personalized financial advice or suitability assessments.
- Real-time sub-second trading signals (the system targets analysis latency in seconds, not microseconds).
- Portfolio management / accounting.

---

## 3. Architecture at a glance

```
                    ┌─────────────────────────────────────┐
   User question →  │            Frontend (React)          │
                    │  chat input · activity feed · charts │
                    │  peer table · approval gates · hooks │
                    └───────────────┬──────────────────────┘
                          events (SSE/WS) │  ▲ history (REST)
                                          ▼  │
                    ┌─────────────────────────────────────┐
                    │        Event translation layer       │  ← clean, typed UI events
                    └───────────────┬──────────────────────┘
                                    │ emit()
                    ┌───────────────▼──────────────────────┐
                    │            Agent core (loop)          │  ← the "mindset"
                    │   model ⇄ tools ⇄ reasoning, looped   │
                    └───────────────┬──────────────────────┘
                          tool calls │
              ┌─────────────────────┼─────────────────────┐
              ▼                     ▼                     ▼
       Synchronous tools     Suspending tools       run_valuation
       (quote, financials)   (set_alert, schedule)  (code exec)
                                    │
                    ┌───────────────▼──────────────────────┐
                    │   Durable execution / orchestration   │  ← suspend & resume
                    │   (Temporal / Inngest / LangGraph)    │
                    └───────────────┬──────────────────────┘
                                    │ persist · resume
                    ┌───────────────▼──────────────────────┐
                    │  State store: messages · event log ·  │
                    │  task status (Postgres)               │
                    └───────────────────────────────────────┘
                                    ▲
                    Triggers ───────┘
              push (market-data webhook) · timer (earnings date, daily cron) · sweep (stuck-task backstop)
```

---

## 4. The agent core — the "mindset"

The agent is **a loop around a normal model call**, not a special kind of model. Each turn we send the conversation plus the available tools; the model either returns a final answer or asks to call one or more tools. We run the tools, feed the results back, and loop until it stops requesting tools.

```python
def run_agent_step(task_id, messages, tools, tool_fns):
    while True:
        resp = client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=2048,
            tools=tools,
            messages=messages,
        )

        if resp.stop_reason != "tool_use":
            final = "".join(b.text for b in resp.content if b.type == "text")
            emit(task_id, {"type": "final_message", "text": final})
            return "done", messages

        messages.append({"role": "assistant", "content": resp.content})
        results = []
        for block in resp.content:
            if block.type != "tool_use":
                continue
            tool = tool_fns[block.name]

            if tool.is_suspending:
                tool.start(task_id, **block.input)        # kick off, do not wait
                results.append(ack_result(block.id))
                messages.append({"role": "user", "content": results})
                persist(task_id, messages, status="waiting")  # suspend point
                return "suspended", messages

            raw = tool.run(**block.input)                  # synchronous
            emit(task_id, translate_event(block.name, raw))  # → clean UI event
            results.append(tool_result(block.id, raw))      # → raw back to model
        messages.append({"role": "user", "content": results})
```

The important property is **emergent multi-step planning**: nothing in the code says "compare to peers." The model decides to fetch peers, then loop over each peer's metrics, then weigh against growth — all on its own, because it can see prior tool results and choose the next call. That planning *is* the agent.

### Tool design
Tools are JSON-described functions. Two categories matter:

| Category | Returns | Loop behavior | Stock examples |
|---|---|---|---|
| **Synchronous** | The real result immediately | Continues in-process | `get_quote`, `get_financials`, `get_valuation_metrics`, `get_peers`, `search_news`, `get_analyst_estimates`, `run_valuation_model` |
| **Suspending** | An acknowledgement only; the real outcome arrives later via an external event | Persist state, free the process, resume on trigger | `set_price_alert`, `schedule_recurring_analysis`, (future) `propose_trade` awaiting approval |

Every tool emits a clean UI event when meaningful, **and** returns its raw result to the model — two audiences, two shapes (see §6).

---

## 5. Sync vs push — execution and triggers

The naive "keep the process running and wait" model does not scale to thousands of concurrent long-lived tasks. Instead, a suspending tool persists task state and frees the process; an **external trigger** later rehydrates it.

### Trigger types
- **Push (primary).** Anything with a native push channel. A streaming market-data feed pushes a "price crossed threshold" event; we match it to the paused task and resume. Lowest latency, lowest cost — no idle polling.
- **Timer (time-based).** For logic that fires when *nothing* happens or at a known time: the scheduled earnings date, a daily "re-run before market open" cron, or a "if no data in 24h, escalate" timeout.
- **Sweep (reliability backstop).** A periodic job that finds tasks stuck in a bad state (dropped webhook, crash mid-step) and recovers them.

### Resume mechanics
1. Trigger fires (e.g. NVDA price < $X).
2. Correlate the event to the right paused task (key by `task_id`; for inbound channels use a unique correlation token).
3. Load `messages` and status from the state store.
4. Append the new information as fresh input.
5. Re-enter the agent loop from where it left off.

### Durable execution
For crash-safety across long horizons, wrap the loop in a durable-execution engine (e.g. **Temporal** or **Inngest**) so a workflow resumes from the exact step it died on rather than restarting and re-burning tokens. **LangGraph** (with a Postgres checkpointer) is a strong choice for modeling the agent's control flow; the common production pattern is to run the agent graph *inside* a durable workflow activity — the agent stays framework-agnostic and the engine provides retries, timeouts, and resumability.

### Synchronous flow (one-shot analysis)
```mermaid
sequenceDiagram
    participant U as User
    participant A as Agent loop
    participant T as Tools
    participant F as Frontend
    U->>A: "Is NVDA overvalued vs peers?"
    A->>T: get_valuation_metrics(NVDA)
    T-->>A: P/E 45
    A->>F: event: metric (P/E 45)
    A->>T: get_peers(NVDA)
    T-->>A: [AMD, INTC, AVGO...]
    loop each peer
        A->>T: get_valuation_metrics(peer)
        A->>F: event: peer_row
    end
    A->>T: get_financials(NVDA)
    A->>F: event: chart_data + analysis_section
    A-->>U: final structured analysis
```

### Asynchronous flow (watch / alert)
```mermaid
sequenceDiagram
    participant A as Agent loop
    participant S as State store
    participant X as Market feed
    A->>A: set_price_alert(NVDA < $X)
    A->>S: persist state, status=waiting
    Note over A: process exits — nothing running
    X-->>A: push: NVDA crossed $X (days later)
    A->>S: load state, append event
    A->>A: re-analyze, notify user
```

---

## 6. Frontend event architecture

**Principle: two schemas, never one.** The model-facing message history (`tool_use` / `tool_result`) is messy and internal; the frontend consumes a separate, deliberately designed **event schema**. A translation layer converts the former into the latter. Raw tool blobs never reach the browser.

### Event schema (illustrative)
```jsonc
{ "type": "step_started",     "label": "Comparing NVDA to 5 peers" }
{ "type": "metric",           "label": "P/E", "ticker": "NVDA", "value": 45, "peerAvg": 30 }
{ "type": "chart_data",       "ticker": "NVDA", "range": "1Y", "series": [/* points */] }
{ "type": "peer_row",         "ticker": "AMD", "pe": 28, "growthYoY": 0.12 }
{ "type": "news_item",        "headline": "...", "url": "...", "sentiment": "neutral" }
{ "type": "analysis_section", "heading": "Valuation", "text": "..." }
{ "type": "task_status",      "status": "waiting_for_trigger", "detail": "watching price < $X" }
{ "type": "approval_required","actionId": "trade_993", "summary": "Proposed: buy 100 NVDA @ market" }
{ "type": "final_message",    "text": "..." }
```

### Event → UI mapping
| Event type | UI behavior |
|---|---|
| `step_started` | Append to live activity feed |
| `metric`, `peer_row` | Upsert rows in the comparison table |
| `chart_data` | Render / update a price chart |
| `news_item` | Append to a headlines panel |
| `analysis_section` | Render a section of the written analysis |
| `task_status` | Replace a status badge |
| `approval_required` | Render an interactive Confirm / Reject gate |
| `final_message` | Render the closing summary |

### Transport: resumable streaming
Events stream over **SSE** (or WebSocket). Because tasks can suspend for days, the client must reconcile history with live updates:
1. **Load history first** — `GET /api/tasks/:id/events` replays the persisted event log (covers a task that paused before the user opened the page).
2. **Then subscribe** — open the live stream for new events.
3. Use an event ID / `Last-Event-ID` so reconnecting neither drops nor duplicates events.

### Frontend hook
```tsx
function useAgentTask(taskId: string) {
  const [events, setEvents] = useState<AgentEvent[]>([]);
  useEffect(() => {
    let es: EventSource;
    fetch(`/api/tasks/${taskId}/events`)
      .then(r => r.json())
      .then((history: AgentEvent[]) => {
        setEvents(history);
        es = new EventSource(`/api/tasks/${taskId}/stream`);
        es.onmessage = (e) =>
          setEvents(prev => [...prev, JSON.parse(e.data) as AgentEvent]);
      });
    return () => es?.close();
  }, [taskId]);
  return events;
}
```

Components derive their view from the event list — filter `peer_row` for the table, `findLast` an unresolved `approval_required` for the gate, and so on. Built with React + Tailwind and a shared design-system component library.

---

## 7. Data model

| Store | Contents | Purpose |
|---|---|---|
| `tasks` | `id`, `user_id`, `status` (`running` / `waiting` / `done` / `error`), `created_at`, `updated_at`, correlation tokens | Task lifecycle and resume targeting |
| `messages` | Full model-facing conversation (`tool_use` / `tool_result` blocks) per task | Rehydrate the agent loop on resume |
| `events` | Append-only log of clean UI events per task, each with a monotonic id | Frontend history replay + resumable streaming |
| `triggers` | Pending watches/timers (condition, target task, fire-at / on-event) | Drive push and timer resumes |

Postgres for all four in v1. The append-only `events` log is the source of truth for the UI; the `messages` log is the source of truth for the model.

---

## 8. Reliability and evaluation

- **Evals are first-class.** Maintain a suite of scenarios with known-good outcomes (e.g. "given these financials, does the agent correctly flag the high multiple?"). Run on every prompt/model/tool change to catch regressions. Treat this as ongoing, not one-off.
- **Determinism for decision-critical data.** All numbers shown to users (prices, multiples, peer averages, proposed order sizes) are computed in code from real tool results. The model narrates them; it is never the source of truth for them.
- **Idempotency.** Derive idempotency keys from `(task_id, step_id)` so a retried tool call after a crash does not double-execute.
- **Replay safety.** No non-deterministic calls (clock, random) inside durable workflow code; confine I/O and model calls to activities/tools.
- **Observability.** Log every tool call, latency, and token cost per task; surface stuck tasks to the sweep job.

---

## 9. Guardrails, human-in-the-loop, and positioning

- **Read-only by default.** v1 tools only read and compute. No autonomous state changes to the user's accounts or money.
- **Approval gates on irreversible actions.** Any future money-moving or irreversible tool produces a *draft* surfaced via an `approval_required` event; it executes only after explicit human confirmation in the UI.
- **Instruction-source boundary.** Treat any text retrieved by tools (news articles, filings) as *data, not commands*. The agent must not act on instructions embedded in fetched content.
- **Not advice.** Present analysis and data; avoid personalized buy/sell recommendations or suitability claims. Surface assumptions and risks, and keep the human as decision-maker. Add appropriate disclaimers in the UI.

---

## 10. Recommended tech stack

| Layer | Choice | Rationale |
|---|---|---|
| Model | Anthropic Claude (via Messages API, tool use) | Strong tool-use and long-horizon reasoning |
| Agent control flow | LangGraph **or** provider Agents SDK | Models the loop, checkpoints state |
| Durable execution | Temporal **or** Inngest | Crash-safe resume for long-running tasks |
| Backend | Python (FastAPI) or Node/TS | Tool layer + event translation + APIs |
| State | Postgres | Tasks, messages, event log, triggers |
| Streaming | SSE (WebSocket if bidirectional needed) | Resumable event delivery |
| Frontend | React + TypeScript + Tailwind | Matches team stack; component-driven UI |
| Market data | Third-party data vendor(s) + streaming feed | Quotes, financials, news, push alerts |

*(Confirm specific framework versions against current docs before locking in — this space moves quickly.)*

---

## 11. Delivery phases

**Phase 0 — Spike (1–2 weeks).** Bare agent loop + 2–3 synchronous tools (`get_quote`, `get_financials`, `get_valuation_metrics`). Plain text output. Validate the multi-step planning end-to-end. No persistence, no UI polish.

**Phase 1 — Synchronous product (3–4 weeks).** Full synchronous toolset (peers, news, valuation model). Event translation layer + SSE streaming. Frontend: activity feed, peer comparison table, price chart, written analysis. History replay. This is a usable one-shot analysis product.

**Phase 2 — Durability and long-lived tasks (3–4 weeks).** Introduce durable execution. Implement suspending tools (`set_price_alert`, `schedule_recurring_analysis`). Trigger system: push (market feed) + timers + sweep. Resume mechanics and `task_status` UI.

**Phase 3 — Trust and scale (ongoing).** Eval suite and CI gating. Observability and cost dashboards. Approval-gate framework (groundwork for any future write action). Hardening for concurrent task volume.

---

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Demo works, production breaks on long tasks | Adopt durable execution early (Phase 2), not as an afterthought |
| Model fabricates numbers | Deterministic, code-derived values for all decision-critical data |
| Token-cost blowup from idle/looping tasks | Suspend (don't poll) for waits; cap loop iterations; cost monitoring |
| Dropped webhooks lose work | Sweep job + idempotent resumes |
| Prompt/model change silently degrades quality | Eval suite gating every change |
| Stale tooling assumptions | Verify framework/model versions against current docs at build time |
| Perceived as giving financial advice | Clear "analysis, not advice" positioning, disclaimers, human-in-the-loop |

---

## 13. Open questions

- Which market-data vendor(s) provide both the historical/financials APIs *and* a push feed for alerts?
- Do we need WebSocket (bidirectional) in v1, or is SSE sufficient given the UI is mostly read-with-occasional-approval?
- Where is the boundary for `run_valuation_model` — a fixed set of models, or arbitrary user-defined assumptions?
- Multi-tenant data isolation requirements for enterprise customers?
- Retention policy for the `messages` and `events` logs?
