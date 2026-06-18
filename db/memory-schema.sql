-- Phase C (Memory & reflection) — the firm's decision log.
-- Every firm run records its final, risk-gated decision plus a snapshot of the
-- context it saw, so future runs can recall what they did before and how it
-- turned out (TradingAgents decision-log + FinMem reflection). The rationale is
-- embedded into pgvector so the firm can semantically recall "similar past
-- setups" across tickers (RAG-as-memory), reusing the Phase A embedding stack.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS decisions (
  id              SERIAL PRIMARY KEY,
  ticker          TEXT NOT NULL,
  action          TEXT NOT NULL,              -- BUY | SELL | HOLD (the gated final action)
  approved        BOOLEAN NOT NULL,           -- did the risk manager APPROVE the trader's call?
  conviction      TEXT,                       -- low | medium | high (parsed from the trader)
  qty             INTEGER,                    -- shares acted on (Phase D execution); NULL for HOLD/now
  price_at        NUMERIC,                    -- deterministic quote at decision time = return basis
  rationale       TEXT NOT NULL,              -- the risk manager's final reasoning
  snapshot_json   JSONB,                      -- trader text, position context, debate digest, etc.
  embedding       vector(384),               -- embedded rationale, for semantic recall (nullable)
  task_id         INTEGER,                    -- the run (tasks.id) whose events are this decision's LLM execution log
  decided_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  realized_return NUMERIC,                    -- % price move since the decision (filled by review job)
  reviewed_at     TIMESTAMPTZ                 -- when the review job last scored it
);

-- Recent-first lookup of a ticker's own history (Phase C step 2).
CREATE INDEX IF NOT EXISTS idx_decisions_ticker ON decisions(ticker, decided_at DESC);

-- HNSW cosine index for semantic "similar past setups" recall (Phase C step 3).
CREATE INDEX IF NOT EXISTS idx_decisions_embedding
  ON decisions USING hnsw (embedding vector_cosine_ops);
