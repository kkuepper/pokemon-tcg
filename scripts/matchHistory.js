// Older Limitless results for deck strength (scripts/deckStrength.js,
// docs/deck-strength.md). The meta list, deck pages and matchups use the last
// SAMPLE_WINDOW_DAYS; strength also learns from the weeks before, so a deck's
// strength carries over from week to week and this week's games refine it.
//
// A finished tournament never changes, so each one is fetched once and kept
// in a cache directory as a compact record: its date and its matches
// [player, player, deck, deck, result], players as short hashes (identity is
// all the model needs). Locally the cache lives in .cache/ (gitignored); in CI
// the deploy workflow keeps it with actions/cache.
//
// Requests: a tournament in the current window is fetched anyway and cached
// once it has settled. Older ones missing from the cache (first run, lost
// cache) are fetched newest first, but only with request capacity that is free
// right now (no rate-limit waits) and at most HISTORY_MAX_REQUESTS per run, so
// a normal build stays fast. Backfill mode (LIMITLESS_HISTORY_BACKFILL=1, used
// by the weekly scheduled deploy) may wait out the rate limit and fill a cold
// cache in one run. History is best effort: a failed request stops the
// backfill, never the refresh.
//
// Window and weights: tested on Oct 24 – Dec 4, 2026 (docs/deck-strength.md),
// strength predicted held-out tournaments better with every extra week up to
// five, and best with every match counting the same (any half-life did worse).

import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'

/** How far back strength looks. */
export const HISTORY_DAYS = 35
/** A match this many days older counts half as much; null = every match counts the same. */
export const HISTORY_HALF_LIFE_DAYS = null
/** Tournaments younger than this may still be running: not cached yet. */
export const SETTLED_MS = 36 * 3600_000
/** Most standings + pairings requests one refresh spends filling the cache. */
export const HISTORY_MAX_REQUESTS = 40
/** The same in backfill mode, which may wait out the rate limit. */
export const HISTORY_BACKFILL_MAX_REQUESTS = 400
const RECORD_VERSION = 1

/** Standard play only: CUSTOM and NOEX events have their own rules and decks. */
export function isStandardFormat(t) {
  return t?.format == null || t.format === 'STANDARD'
}

/** Stable short id for a Limitless username (the model only needs identity). */
export function playerKey(name) {
  return createHash('sha256').update(String(name)).digest('base64url').slice(0, 12)
}

/** Result for player 1: 1, 0, 0.5 (tie); null for byes and unreported matches. */
export function pairingResult(p) {
  if (!p?.player1 || !p?.player2 || p.winner == null || p.winner === -1) return null
  if (p.winner === 0) return 0.5
  if (p.winner === p.player1) return 1
  if (p.winner === p.player2) return 0
  return null
}

/**
 * @param {{ id: string, date: string }} tournament
 * @param {Array<{ player?: string, deck?: { id?: string } | null }>} standings
 * @param {Array<object>} pairings
 */
export function compactTournament(tournament, standings, pairings) {
  const deckOf = new Map()
  for (const s of standings) if (s?.player && s.deck?.id) deckOf.set(s.player, s.deck.id)
  const matches = []
  for (const p of pairings) {
    const y = pairingResult(p)
    if (y == null) continue
    matches.push([playerKey(p.player1), playerKey(p.player2), deckOf.get(p.player1) ?? null, deckOf.get(p.player2) ?? null, y])
  }
  return { v: RECORD_VERSION, id: tournament.id, date: tournament.date, matches }
}

function isRecord(r) {
  return r != null && r.v === RECORD_VERSION && typeof r.id === 'string' && !Number.isNaN(Date.parse(r.date)) && Array.isArray(r.matches)
}

/** Cached records by tournament id; unreadable or outdated files are ignored. */
export function readHistoryCache(dir) {
  const out = new Map()
  if (!dir || !existsSync(dir)) return out
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    try {
      const r = JSON.parse(readFileSync(join(dir, f), 'utf8'))
      if (isRecord(r) && `${r.id}.json` === f) out.set(r.id, r)
    } catch {
      // A broken file is refetched.
    }
  }
  return out
}

const SAFE_ID = /^[A-Za-z0-9_-]+$/

export function writeHistoryRecord(dir, record) {
  if (!SAFE_ID.test(record.id)) return
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${record.id}.json`)
  writeFileSync(`${file}.tmp`, JSON.stringify(record))
  renameSync(`${file}.tmp`, file)
}

/**
 * Deletes cached records more than a week older than the history window, so
 * the cache stays a few MB. Returns how many were removed.
 */
export function pruneHistoryCache(dir, now, days = HISTORY_DAYS) {
  const cutoff = now.getTime() - (days + 7) * 86400e3
  let removed = 0
  for (const [id, r] of readHistoryCache(dir)) {
    if (Date.parse(r.date) >= cutoff) continue
    try {
      unlinkSync(join(dir, `${id}.json`))
      removed += 1
    } catch {
      // Already gone.
    }
  }
  return removed
}

export function isSettled(tournament, now) {
  return now.getTime() - Date.parse(tournament.date) >= SETTLED_MS
}

/**
 * Records for `older` (tournaments before the current window): from the
 * cache, else fetched while requests are free and the cap allows.
 * @param {{
 *   fetchJson: (path: string) => Promise<any>,
 *   available?: () => number,   requests the client can make now without waiting
 *   older: Array<{ id: string, date: string }>,
 *   cacheDir: string | null,
 *   maxRequests?: number,
 *   stop?: () => boolean,       true once the refresh's time is short
 *   log?: (msg: string) => void,
 * }} opts
 * @returns {Promise<{ records: Array<ReturnType<typeof compactTournament>>, fetched: number, missing: number }>}
 */
export async function loadHistory({ fetchJson, available = () => Infinity, older, cacheDir, maxRequests = HISTORY_MAX_REQUESTS, stop = () => false, log = () => {} }) {
  const cache = readHistoryCache(cacheDir)
  const records = []
  let requests = 0
  let fetched = 0
  let missing = 0
  let backfill = true
  const newestFirst = [...older].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  for (const t of newestFirst) {
    const hit = cache.get(t.id)
    if (hit) {
      records.push(hit)
      continue
    }
    if (!backfill || requests + 2 > maxRequests || available() < 2 || stop()) {
      missing += 1
      continue
    }
    try {
      requests += 2
      const standings = await fetchJson(`/tournaments/${t.id}/standings`)
      const pairings = await fetchJson(`/tournaments/${t.id}/pairings`)
      if (!Array.isArray(standings) || !Array.isArray(pairings)) throw new Error('not an array')
      const record = compactTournament(t, standings, pairings)
      if (cacheDir) writeHistoryRecord(cacheDir, record)
      records.push(record)
      fetched += 1
    } catch (err) {
      log(`Match history: tournament ${t.id} failed (${err instanceof Error ? err.message : String(err)}); using the history we have`)
      backfill = false
      missing += 1
    }
  }
  return { records, fetched, missing }
}

/** Weight of a match `ageDays` old; every match counts fully without a half-life. */
export function recencyWeight(ageDays, halfLife = HISTORY_HALF_LIFE_DAYS) {
  if (halfLife == null || !(halfLife > 0) || !Number.isFinite(halfLife)) return 1
  return Math.pow(0.5, Math.max(0, ageDays) / halfLife)
}
