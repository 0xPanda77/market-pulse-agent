-- Market Pulse Agent — full schema (Phase 3, step 10)
-- Shares the local Postgres instance with other side projects, so all
-- tables below live in the default "public" schema with their own names.

-- User's portfolio positions
CREATE TABLE IF NOT EXISTS positions (
  id SERIAL PRIMARY KEY,
  ticker TEXT NOT NULL,
  shares NUMERIC NOT NULL,
  avg_buy_price NUMERIC NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Stocks to watch (no position yet)
CREATE TABLE IF NOT EXISTS watchlist (
  id SERIAL PRIMARY KEY,
  ticker TEXT NOT NULL,
  notes TEXT,
  price_target NUMERIC,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Agent task lifecycle (one row per user question)
CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Full model-facing conversation per task (tool_use / tool_result blocks)
-- Source of truth for the model; used to rehydrate the agent on resume
CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_task_id ON messages(task_id);

-- Append-only log of clean UI events per task
-- Source of truth for the frontend; enables history replay
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_task_id ON events(task_id);

-- Daily market briefings (auto-generated)
CREATE TABLE IF NOT EXISTS briefings (
  id SERIAL PRIMARY KEY,
  summary TEXT NOT NULL,
  market_snapshot_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- API response cache — keyed by (api, ticker, endpoint) packed into cache_key
CREATE TABLE IF NOT EXISTS api_cache (
  id SERIAL PRIMARY KEY,
  cache_key TEXT NOT NULL UNIQUE,
  response_json JSONB NOT NULL,
  cached_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
