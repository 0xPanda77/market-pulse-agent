// Phase D — Alpaca paper-trading client (REST).
//
// When ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY are set, this hits the real
// Alpaca *paper* API. Until then it runs in DRY-RUN: getAccount/getPositions
// return safe mock values so the executor can still size orders and apply every
// guard, and submitMarketOrder refuses to run (the executor logs a would-be
// trade instead). This is what lets us build & test all of Phase D with no keys.

import { isAlpacaConfigured, getAlpacaKeyId, getAlpacaSecret, DRY_RUN_EQUITY } from '../trade-config'

const BASE_URL = process.env.ALPACA_BASE_URL ?? 'https://paper-api.alpaca.markets'

export interface Account {
  equity: number
  cash: number
  buyingPower: number
  dryRun: boolean
}

export interface AlpacaPosition {
  symbol: string
  qty: number
  avgEntryPrice: number
  marketValue: number
  unrealizedPl: number
}

async function alpacaFetch(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'APCA-API-KEY-ID': getAlpacaKeyId() ?? '',
      'APCA-API-SECRET-KEY': getAlpacaSecret() ?? '',
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Alpaca ${init?.method ?? 'GET'} ${path} → HTTP ${res.status} ${body.slice(0, 200)}`)
  }
  return res.json()
}

// The agent's live cash/equity. Dry-run returns a paper-account-sized mock.
export async function getAccount(): Promise<Account> {
  if (!isAlpacaConfigured()) {
    return { equity: DRY_RUN_EQUITY, cash: DRY_RUN_EQUITY, buyingPower: DRY_RUN_EQUITY, dryRun: true }
  }
  const a = (await alpacaFetch('/v2/account')) as Record<string, string>
  return {
    equity: Number(a.equity),
    cash: Number(a.cash),
    buyingPower: Number(a.buying_power),
    dryRun: false,
  }
}

// Current holdings. Dry-run starts flat (empty) — a clean paper account.
export async function getPositions(): Promise<AlpacaPosition[]> {
  if (!isAlpacaConfigured()) return []
  const rows = (await alpacaFetch('/v2/positions')) as Array<Record<string, string>>
  return rows.map(p => ({
    symbol: p.symbol,
    qty: Number(p.qty),
    avgEntryPrice: Number(p.avg_entry_price),
    marketValue: Number(p.market_value),
    unrealizedPl: Number(p.unrealized_pl),
  }))
}

export async function getPosition(symbol: string): Promise<AlpacaPosition | null> {
  const positions = await getPositions()
  return positions.find(p => p.symbol.toUpperCase() === symbol.toUpperCase()) ?? null
}

// Submit a market order. Only callable with real keys — the executor must not
// call this in dry-run (it logs a would-be trade instead).
export async function submitMarketOrder(params: {
  symbol: string
  qty: number
  side: 'buy' | 'sell'
}): Promise<{ orderId: string; status: string }> {
  if (!isAlpacaConfigured()) {
    throw new Error('submitMarketOrder called without Alpaca keys (should be dry-run)')
  }
  const order = (await alpacaFetch('/v2/orders', {
    method: 'POST',
    body: JSON.stringify({
      symbol: params.symbol.toUpperCase(),
      qty: String(params.qty),
      side: params.side,
      type: 'market',
      time_in_force: 'day',
    }),
  })) as Record<string, string>
  return { orderId: order.id, status: order.status }
}
