// Phase D — trading configuration (env-driven, with safe defaults).
//
// Everything that governs the autonomous trader's behaviour lives here so the
// guardrails are in one obvious place. All values are read lazily from env so a
// cron/worker picks up changes without a code edit.

function num(name: string, fallback: number): number {
  const v = process.env[name]
  const n = v != null ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}

// Which tickers the autonomous worker trades. Kept SEPARATE from the research
// `watchlist` table on purpose — for now we deliberately trade only NVDA while
// testing. Override with TRADE_TICKERS="NVDA,AMD" later.
export function getTradeTickers(): string[] {
  return (process.env.TRADE_TICKERS ?? 'NVDA')
    .split(',')
    .map(t => t.trim().toUpperCase())
    .filter(Boolean)
}

export interface TradeGuards {
  maxPositionPct: number // max fraction of account equity to hold in one name
  maxTradesPerDay: number // per ticker, per calendar day (counts dry-run too)
  dailyLlmCallBudget: number // stop the sweep once this many LLM calls are spent
}

export function getTradeGuards(): TradeGuards {
  return {
    maxPositionPct: num('MAX_POSITION_PCT', 0.05), // 5% of equity
    maxTradesPerDay: num('MAX_TRADES_PER_DAY', 3),
    dailyLlmCallBudget: num('DAILY_LLM_CALL_BUDGET', 200), // free-tier guard
  }
}

// Alpaca credentials. Accept either the short names (ALPACA_KEY/ALPACA_SECRET)
// or the canonical Alpaca env names (ALPACA_API_KEY_ID/ALPACA_API_SECRET_KEY).
export function getAlpacaKeyId(): string | undefined {
  return process.env.ALPACA_KEY ?? process.env.ALPACA_API_KEY_ID
}
export function getAlpacaSecret(): string | undefined {
  return process.env.ALPACA_SECRET ?? process.env.ALPACA_API_SECRET_KEY
}

// True once real Alpaca paper keys are present. Until then the executor runs in
// DRY-RUN mode: it sizes the order and applies every guard, but logs a would-be
// trade instead of submitting one. This lets us build & test all of Phase D
// before any account exists.
export function isAlpacaConfigured(): boolean {
  return Boolean(getAlpacaKeyId() && getAlpacaSecret())
}

// Paper account starting equity, used to size orders while in dry-run (Alpaca
// paper accounts start at $100k). Once configured we read the real number.
export const DRY_RUN_EQUITY = num('DRY_RUN_EQUITY', 100_000)
