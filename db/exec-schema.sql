-- Phase D (Autonomy + execution) — the trade log.
-- Every execution attempt the autonomous worker makes is recorded here: real
-- paper orders, dry-run "would-have" orders (when Alpaca keys aren't set yet),
-- and skips/rejections from the guardrails. It is both an audit trail and the
-- source of truth for the "max trades per day" guard.

CREATE TABLE IF NOT EXISTS trades (
  id           SERIAL PRIMARY KEY,
  ticker       TEXT NOT NULL,
  side         TEXT,                       -- buy | sell (null when skipped before a side applies, e.g. HOLD)
  qty          NUMERIC,                    -- shares (null when skipped before sizing)
  price        NUMERIC,                    -- reference price at decision time
  status       TEXT NOT NULL,              -- dry_run | submitted | skipped | rejected
  reason       TEXT,                       -- why skipped/rejected, or order note
  order_id     TEXT,                       -- Alpaca order id (null in dry-run)
  decision_id  INTEGER REFERENCES decisions(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fast "how many trades have we placed for this ticker today?" lookups.
CREATE INDEX IF NOT EXISTS idx_trades_ticker_created ON trades(ticker, created_at DESC);
