// Unit test for the quota-aware LLM retry classifier (no network / no LLM).
// Verifies that we retry the right transient errors and — crucially for the
// free tier — REFUSE to retry deterministic errors and daily-cap rate limits.
//
//   npm run test:retry

import { classifyLlmError, planRetry } from '../src/lib/llm'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
  ok ? passed++ : failed++
}

// Synthetic errors shaped like the AI SDK's APICallError.
const fnGlitch = { message: 'Failed to call a function. Please adjust your prompt.', statusCode: 400 }
const rateMinute = { message: 'Rate limit reached. Please try again in 2.5s.', statusCode: 429 }
const rateDaily = { message: 'Rate limit reached for tokens per day (TPD). Try again later.', statusCode: 429 }
const server503 = { message: 'Service Unavailable', statusCode: 503 }
const authErr = { message: 'Invalid API Key', statusCode: 401 }
const badReq = { message: 'invalid request: bad model', statusCode: 400 }
const network = { message: 'fetch failed', cause: { message: 'ECONNRESET' } }

console.log('\n=== Retry classifier test ===\n')

// 1. classification
check('function-call glitch is retryable', classifyLlmError(fnGlitch).retryable, classifyLlmError(fnGlitch).reason)
check('per-minute rate limit is retryable', classifyLlmError(rateMinute).retryable, classifyLlmError(rateMinute).reason)
check('per-minute rate limit parses Retry-After', classifyLlmError(rateMinute).retryAfterMs === 2500, `${classifyLlmError(rateMinute).retryAfterMs}ms`)
check('DAILY rate limit is NOT retryable (quota guard)', !classifyLlmError(rateDaily).retryable, classifyLlmError(rateDaily).reason)
check('5xx is retryable', classifyLlmError(server503).retryable, classifyLlmError(server503).reason)
check('auth error is NOT retryable', !classifyLlmError(authErr).retryable, classifyLlmError(authErr).reason)
check('generic 400 is NOT retryable', !classifyLlmError(badReq).retryable, classifyLlmError(badReq).reason)
check('network error is retryable', classifyLlmError(network).retryable, classifyLlmError(network).reason)

// 2. planRetry honors attempt cap (default 3) — protects quota
check('retries on attempt 1', planRetry(fnGlitch, 1).retry)
check('retries on attempt 2', planRetry(fnGlitch, 2).retry)
check('STOPS at attempt 3 (cap)', !planRetry(fnGlitch, 3).retry, planRetry(fnGlitch, 3).reason)

// 3. planRetry fails fast on a long provider-requested wait (daily cap disguised)
const longWait = { message: 'Rate limit. Please try again in 3600s.', statusCode: 429 }
check('long Retry-After => fail fast (no blocking/burning budget)', !planRetry(longWait, 1).retry, planRetry(longWait, 1).reason)

// 4. a short wait is honored
const plan = planRetry(rateMinute, 1)
check('short Retry-After => retry with that wait', plan.retry && plan.waitMs === 2500, `${plan.waitMs}ms`)

console.log(`\n=== ${passed} passed, ${failed} failed ===\n`)
process.exit(failed > 0 ? 1 : 0)
