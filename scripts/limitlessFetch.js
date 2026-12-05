// Limitless API client for the build: one JSON request with a timeout,
// retries with exponential backoff on 5xx / network errors / timeouts, and
// HTTP 429 handled by waiting for its Retry-After header.
//
// Rate limit: the API allows 50 requests per 5 minutes; a full refresh makes
// about 27, so the retries are few and spaced out, and buildMetaDecks stops
// at the first tournament that still fails (the run is failing anyway).
// As a safety margin each client also throttles itself to RATE_LIMIT_MAX
// requests (retries included) per rolling RATE_LIMIT_WINDOW_MS; a normal
// build never reaches it, a retry-heavy one waits instead of earning 429s.

export const LIMITLESS_API = 'https://play.limitlesstcg.com/api'
/** Per request, headers and body. */
export const FETCH_TIMEOUT_MS = 20_000
/** First try + retries. */
export const MAX_ATTEMPTS = 4
/** Waits 2 s, 4 s, 8 s between attempts (plus jitter) unless Retry-After says otherwise. */
export const BACKOFF_BASE_MS = 2_000
/** Self-imposed ceiling, comfortably under the API's 50 requests per 5 minutes. */
export const RATE_LIMIT_MAX = 40
export const RATE_LIMIT_WINDOW_MS = 5 * 60_000
/** Longest Retry-After we'll honour; a longer one fails the run instead of stalling the build. */
export const RETRY_AFTER_MAX_MS = 5 * 60_000

export class LimitlessFetchError extends Error {
  /** @param {string} message @param {{ status?: number, malformed?: boolean }} [info] */
  constructor(message, info = {}) {
    super(message)
    this.name = 'LimitlessFetchError'
    this.status = info.status
    this.malformed = !!info.malformed
  }
}

/**
 * Retry-After as milliseconds: delay-seconds or an HTTP date. null when absent or unreadable.
 * @param {string | null | undefined} value
 * @param {number} nowMs
 */
export function parseRetryAfter(value, nowMs = Date.now()) {
  if (value == null || value === '') return null
  const s = String(value).trim()
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000)
  const at = Date.parse(s)
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs)
}

/** Backoff before attempt `attempt + 1` (attempt counts from 1). */
export function backoffMs(attempt, base = BACKOFF_BASE_MS, random = Math.random) {
  return base * 2 ** (attempt - 1) + Math.floor(random() * 250)
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * @param {{
 *   api?: string,
 *   fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   delayMs?: number,          pause after each successful request
 *   timeoutMs?: number,
 *   maxAttempts?: number,
 *   backoffBaseMs?: number,
 *   random?: () => number,
 *   rateLimitMax?: number,     requests per rolling window (0 = no throttle)
 *   rateLimitWindowMs?: number,
 *   clock?: () => number,
 *   log?: (msg: string) => void,
 * }} [opts]
 * @returns {(path: string) => Promise<any>} parsed JSON; throws LimitlessFetchError
 */
export function createFetchJson({
  api = LIMITLESS_API,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  delayMs = 150,
  timeoutMs = FETCH_TIMEOUT_MS,
  maxAttempts = MAX_ATTEMPTS,
  backoffBaseMs = BACKOFF_BASE_MS,
  random = Math.random,
  rateLimitMax = RATE_LIMIT_MAX,
  rateLimitWindowMs = RATE_LIMIT_WINDOW_MS,
  clock = Date.now,
  log = (msg) => console.warn(msg),
} = {}) {
  /** Start times of recent attempts, oldest first. */
  const recent = []
  async function throttle(path) {
    if (!(rateLimitMax > 0)) return
    for (;;) {
      const now = clock()
      while (recent.length && recent[0] <= now - rateLimitWindowMs) recent.shift()
      if (recent.length < rateLimitMax) {
        recent.push(now)
        return
      }
      const wait = recent[0] + rateLimitWindowMs - now
      log(`Limitless API ${path}: ${rateLimitMax} requests in the last ${Math.round(rateLimitWindowMs / 1000)} s; waiting ${(wait / 1000).toFixed(1)} s`)
      await sleep(wait)
    }
  }

  async function fetchJson(path) {
    const url = `${api}${path}`
    let last = ''
    let lastStatus
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await throttle(path)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      let wait = backoffMs(attempt, backoffBaseMs, random)
      try {
        const res = await fetchImpl(url, { signal: controller.signal, headers: { accept: 'application/json' } })
        if (res.ok) {
          const text = await res.text()
          clearTimeout(timer)
          let data
          try {
            data = JSON.parse(text)
          } catch {
            // Not retried: a 200 with a broken body is a data problem, not a blip.
            throw new LimitlessFetchError(`Limitless API ${path}: malformed JSON in a ${res.status} response`, { status: res.status, malformed: true })
          }
          if (delayMs > 0) await sleep(delayMs)
          return data
        }
        lastStatus = res.status
        last = `${res.status} ${res.statusText ?? ''}`.trim()
        if (res.status === 429) {
          const after = parseRetryAfter(res.headers?.get?.('retry-after'))
          if (after != null && after > RETRY_AFTER_MAX_MS) {
            throw new LimitlessFetchError(`Limitless API ${path}: 429 rate limited, Retry-After ${Math.round(after / 1000)} s is longer than we wait`, { status: 429 })
          }
          if (after != null) wait = Math.max(after, 1000)
        } else if (res.status < 500) {
          throw new LimitlessFetchError(`Limitless API ${path}: ${last}`, { status: res.status })
        }
      } catch (err) {
        if (err instanceof LimitlessFetchError) throw err
        last = controller.signal.aborted ? `timed out after ${Math.round(timeoutMs / 1000)} s` : err instanceof Error ? err.message : String(err)
        lastStatus = undefined
      } finally {
        clearTimeout(timer)
      }
      if (attempt < maxAttempts) {
        log(`Limitless API ${path}: ${last}; retry ${attempt}/${maxAttempts - 1} in ${(wait / 1000).toFixed(1)} s`)
        await sleep(wait)
      }
    }
    throw new LimitlessFetchError(`Limitless API ${path}: ${last} (gave up after ${maxAttempts} attempts)`, { status: lastStatus })
  }

  /** Requests that can start now without a rate-limit wait (match history backfill uses only these). */
  fetchJson.available = () => {
    if (!(rateLimitMax > 0)) return Infinity
    const now = clock()
    while (recent.length && recent[0] <= now - rateLimitWindowMs) recent.shift()
    return rateLimitMax - recent.length
  }
  return fetchJson
}
