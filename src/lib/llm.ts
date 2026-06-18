// Shared Groq client + quota-aware retry for the free tier.
//
// Groq's free tier is bounded by requests/tokens-PER-DAY, so retries are not
// free — every extra attempt eats the day's budget. This module therefore:
//   - retries ONLY genuinely transient failures (the "Failed to call a function"
//     tool-call glitch, 5xx, brief per-minute rate limits, network blips),
//   - never retries deterministic errors (bad request, auth) — a re-attempt
//     can't fix them and just burns quota,
//   - FAILS FAST when the provider asks us to wait a long time (a daily cap,
//     not a brief burst) rather than blocking and spending more of the budget,
//   - caps total attempts low (default 1 + 2 retries),
//   - counts calls + retries so quota burn is observable (getLlmUsage).

import { createGroq } from '@ai-sdk/groq'

export const groq = createGroq({ apiKey: process.env.GROQ_API_KEY })

// --- Optional tracing -------------------------------------------------------
// Off by default (production sees nothing). A debug/demo runner can install a
// tracer to capture the exact prompt sent to each LLM role and the text it
// returned — used by scripts/trace-firm.ts to print the full workflow.
export type TraceEvent =
  | { kind: 'llm_request'; label: string; system: string; prompt: string }
  | { kind: 'llm_response'; label: string; text: string }

let tracer: ((e: TraceEvent) => void) | null = null
export function setLlmTracer(fn: ((e: TraceEvent) => void) | null): void {
  tracer = fn
}

// Wrap an LLM call with the retry layer AND emit trace events around it. `meta`
// carries the role label + the exact system/prompt for the trace; `run` is the
// actual generateText thunk (called inline at the call site so types infer).
export async function tracedGenerate<T extends { text: string }>(
  meta: { label: string; system: string; prompt: string },
  run: () => Promise<T>
): Promise<T> {
  tracer?.({ kind: 'llm_request', label: meta.label, system: meta.system, prompt: meta.prompt })
  const result = await withLlmRetry(run, { label: meta.label })
  tracer?.({ kind: 'llm_response', label: meta.label, text: result.text })
  return result
}

// Model tiering (see firm.ts learnings): 8B is unreliable at multi-tool calling
// on Groq, so only the no-tool debaters use it; tool + decision roles use 70B.
export const MODELS = {
  FAST: 'llama-3.1-8b-instant',
  SMART: 'llama-3.3-70b-versatile',
} as const

// --- Free-tier usage accounting -------------------------------------------
// `calls` = total provider requests made (what actually burns the daily quota);
// `retries` = the subset that were extra attempts. Reset per run, log at the end.
let llmCalls = 0
let llmRetries = 0
export function noteLlmCall(): void { llmCalls++ }
export function noteLlmRetry(): void { llmRetries++ }
export function getLlmUsage(): { calls: number; retries: number } {
  return { calls: llmCalls, retries: llmRetries }
}
export function resetLlmUsage(): void { llmCalls = 0; llmRetries = 0 }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

interface ErrInfo { text: string; status?: number; headers?: Record<string, string> }

function readError(err: unknown): ErrInfo {
  const e = err as Record<string, unknown> & { cause?: { message?: string } }
  const parts = [
    typeof e?.message === 'string' ? e.message : '',
    typeof e?.responseBody === 'string' ? e.responseBody : '',
    e?.data != null ? JSON.stringify(e.data) : '',
    e?.cause?.message ?? '',
  ]
  return {
    text: parts.filter(Boolean).join(' | '),
    status: typeof e?.statusCode === 'number' ? e.statusCode : undefined,
    headers: (e?.responseHeaders as Record<string, string> | undefined) ?? undefined,
  }
}

function parseRetryAfterMs(info: ErrInfo): number | undefined {
  const h = info.headers?.['retry-after'] ?? info.headers?.['Retry-After']
  if (h) {
    const secs = Number(h)
    if (!Number.isNaN(secs)) return secs * 1000
  }
  // Groq commonly embeds "Please try again in 2.5s" in the message body.
  const m = info.text.match(/try again in\s+([\d.]+)\s*(ms|s)\b/i)
  if (m) {
    const v = Number(m[1])
    return m[2].toLowerCase() === 'ms' ? v : v * 1000
  }
  return undefined
}

export interface ErrorClass {
  retryable: boolean
  retryAfterMs?: number
  reason: string
}

// Classify a provider error. Narrow on purpose to protect the daily quota.
export function classifyLlmError(err: unknown): ErrorClass {
  const info = readError(err)
  const { text, status } = info

  // Daily quota exhausted: retrying within this run cannot help and only burns
  // more requests — give up so the caller can degrade/abort cleanly.
  if (/per day|daily limit|requests per day|tokens per day|\brpd\b|\btpd\b/i.test(text)) {
    return { retryable: false, reason: 'daily-quota' }
  }
  if (status === 429 || /rate limit|too many requests/i.test(text)) {
    return { retryable: true, retryAfterMs: parseRetryAfterMs(info), reason: 'rate-limit' }
  }
  if (status != null && status >= 500) return { retryable: true, reason: `http-${status}` }
  // The transient Groq tool-call generation glitch we actually hit in testing.
  if (/failed to call a function/i.test(text)) return { retryable: true, reason: 'tool-call-glitch' }
  if (/fetch failed|econnreset|etimedout|enotfound|socket hang up|terminated|network error/i.test(text)) {
    return { retryable: true, reason: 'network' }
  }
  return { retryable: false, reason: status != null ? `http-${status}` : 'non-retryable' }
}

export interface RetryOpts {
  maxAttempts?: number // total attempts incl. the first (default 3 = 1 + 2 retries)
  baseDelayMs?: number
  maxDelayMs?: number // also the longest provider-requested wait we'll honor
  label?: string
}

export interface RetryPlan { retry: boolean; waitMs: number; reason: string }

// Decide whether to retry after a failed attempt, and how long to wait. Shared
// by withLlmRetry (generateText) and the agent route's streaming retry.
export function planRetry(err: unknown, attempt: number, opts: RetryOpts = {}): RetryPlan {
  const maxAttempts = opts.maxAttempts ?? 3
  const baseDelayMs = opts.baseDelayMs ?? 800
  const maxDelayMs = opts.maxDelayMs ?? 10_000

  const c = classifyLlmError(err)
  if (!c.retryable || attempt >= maxAttempts) return { retry: false, waitMs: 0, reason: c.reason }

  const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)) * (0.5 + Math.random())
  const waitMs = c.retryAfterMs ?? backoff
  // A long requested wait means a daily/long cap, not a brief burst — don't block
  // and waste the day's budget; let the caller fail/degrade now.
  if (waitMs > maxDelayMs) return { retry: false, waitMs: 0, reason: `${c.reason}-longwait` }
  return { retry: true, waitMs, reason: c.reason }
}

// Run a (non-streaming) LLM call with quota-aware retries + usage accounting.
export async function withLlmRetry<T>(fn: () => Promise<T>, opts: RetryOpts = {}): Promise<T> {
  const label = opts.label ?? 'llm'
  let attempt = 0
  while (true) {
    attempt++
    noteLlmCall()
    try {
      return await fn()
    } catch (err) {
      const plan = planRetry(err, attempt, opts)
      if (!plan.retry) {
        const c = classifyLlmError(err)
        if (c.retryable) console.warn(`[llm:${label}] not retrying (${plan.reason}) after attempt ${attempt}`)
        throw err
      }
      noteLlmRetry()
      console.warn(`[llm:${label}] transient failure (${plan.reason}); retry after attempt ${attempt}, waiting ${Math.round(plan.waitMs)}ms`)
      await sleep(plan.waitMs)
    }
  }
}
