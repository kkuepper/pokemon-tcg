// Older Limitless results for deck strength (scripts/deckStrength.js,
// docs/deck-strength.md). The meta list, deck pages and matchups use the last
// SAMPLE_WINDOW_DAYS; strength also learns from the weeks before, so a deck's
// strength carries over from week to week and this week's games refine it.
//
// A finished tournament never changes, so each one is fetched once and kept
// in a cache directory as a compact record: its date and its matches
// [player, player, deck, deck, result], players as short hashes (identity is
// all the model needs). Multi-deck events (scripts/multiDeck.js) are kept game
// by game, [player, player, deck, deck, result, slot, slot] with the deck slot
// each player used, so their labels can be re-read like any other. Locally the
// cache lives in .cache/ (gitignored); in CI the deploy workflow keeps it with
// actions/cache.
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
// Deck labels: the matches never change, but Limitless may later recategorize
// a tournament's lists (a renamed or split archetype). With requests left over,
// a record whose labels are more than RELABEL_AFTER_DAYS old gets its decks
// re-read from fresh standings (one request; players are matched by their
// hash), stalest first, so a rename doesn't split a deck between this week's
// label and the old one.
//
// Window and weights: tested on Oct 24 – Dec 4, 2026 (docs/deck-strength.md),
// strength predicted held-out tournaments better with every extra week up to
// five, and best with every match counting the same (any half-life did worse).

import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { deckLabels, labelFor, tournamentResults } from './multiDeck.js'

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
/** A cached record's deck labels are re-read from Limitless once they are this old. */
export const RELABEL_AFTER_DAYS = 7
// 2: multi-deck events game by game. Version 1 records stay usable when they
// have deck labels; one without any is most likely a multi-deck event cached
// before version 2 (every deck unknown) and is fetched again.
const RECORD_VERSION = 2

/**
 * Formats with their own rules and decks. A blocklist, not an allowlist: if
 * Limitless ever labels standard play differently, the refresh keeps working
 * (and logs the label, see unfamiliarFormats) instead of finding no events.
 */
export const NON_STANDARD_FORMATS = new Set(['CUSTOM', 'NOEX'])

/** Standard play only: CUSTOM and NOEX events have their own rules and decks. */
export function isStandardFormat(t) {
  return !NON_STANDARD_FORMATS.has(t?.format)
}

/** Format labels other than STANDARD (or none) that isStandardFormat lets through. */
export function unfamiliarFormats(tournaments) {
  const out = new Set()
  for (const t of tournaments) if (t?.format != null && t.format !== 'STANDARD' && isStandardFormat(t)) out.add(String(t.format))
  return [...out].sort()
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
 * @param {Array<Record<string, any>>} standings  as Limitless returns them
 * @param {Array<Record<string, any>>} pairings   as Limitless returns them
 * @param {string} [labeledAt]  when the standings (deck labels) were fetched; default: the tournament's date
 */
export function compactTournament(tournament, standings, pairings, labeledAt) {
  const matches = []
  for (const p of tournamentResults(standings, pairings).pairings) {
    const y = pairingResult(p)
    if (y == null) continue
    const m = [playerKey(p.player1), playerKey(p.player2), p._deck1 ?? null, p._deck2 ?? null, y]
    if (p._game != null) m.push(p._slot1 ?? null, p._slot2 ?? null)
    matches.push(m)
  }
  return { v: RECORD_VERSION, id: tournament.id, date: tournament.date, ...(labeledAt ? { labeledAt } : {}), matches }
}

const labeledSlots = (matches) => matches.reduce((n, m) => n + (m[2] ? 1 : 0) + (m[3] ? 1 : 0), 0)

/**
 * The record with its decks re-read from fresh standings; null when those
 * label clearly fewer of its players (an incomplete response, not a rename).
 */
export function relabelRecord(record, standings, labeledAt) {
  const labels = deckLabels(standings, playerKey)
  const matches = record.matches.map(([p1, p2, , , y, ...slots]) => [
    p1,
    p2,
    labelFor(labels, p1, slots.length ? slots[0] : undefined),
    labelFor(labels, p2, slots.length ? slots[1] : undefined),
    y,
    ...slots,
  ])
  if (labeledSlots(matches) < 0.9 * labeledSlots(record.matches)) return null
  return { ...record, labeledAt, matches }
}

/** When a record's deck labels were fetched. */
function labelTime(r) {
  const t = Date.parse(r.labeledAt ?? r.date)
  return Number.isNaN(t) ? Date.parse(r.date) : t
}

function isRecord(r) {
  if (r == null || typeof r.id !== 'string' || Number.isNaN(Date.parse(r.date)) || !Array.isArray(r.matches)) return false
  return r.v === RECORD_VERSION || (r.v === 1 && labeledSlots(r.matches) > 0)
}

/** The record in `file`; null if unreadable, outdated or misnamed. */
function readRecord(dir, file) {
  try {
    const r = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    return isRecord(r) && `${r.id}.json` === file ? r : null
  } catch {
    return null
  }
}

/** Cached records by tournament id; unreadable or outdated files are ignored (and refetched). */
export function readHistoryCache(dir) {
  const out = new Map()
  if (!dir || !existsSync(dir)) return out
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    const r = readRecord(dir, f)
    if (r) out.set(r.id, r)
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
 * Deletes what the cache no longer needs, so it stays a few MB: records more
 * than a week older than the history window, files that are no usable record
 * (broken, an older format, misnamed: they would be refetched anyway) and .tmp
 * files left by an interrupted write. Returns how many files were removed.
 */
export function pruneHistoryCache(dir, now, days = HISTORY_DAYS) {
  if (!dir || !existsSync(dir)) return 0
  const cutoff = now.getTime() - (days + 7) * 86400e3
  let removed = 0
  for (const f of readdirSync(dir)) {
    let drop = f.endsWith('.tmp')
    if (f.endsWith('.json')) {
      const r = readRecord(dir, f)
      drop = r == null || Date.parse(r.date) < cutoff
    }
    if (!drop) continue
    try {
      unlinkSync(join(dir, f))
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
 * cache, else fetched while requests are free and the cap allows. Requests
 * left over then refresh stale deck labels (RELABEL_AFTER_DAYS), stalest first.
 * @param {{
 *   fetchJson: (path: string) => Promise<any>,
 *   available?: () => number,   requests the client can make now without waiting
 *   older: Array<{ id: string, date: string }>,
 *   cacheDir: string | null,
 *   maxRequests?: number,
 *   now?: Date,
 *   stop?: () => boolean,       true once the refresh's time is short
 *   log?: (msg: string) => void,
 * }} opts
 * @returns {Promise<{ records: Array<ReturnType<typeof compactTournament>>, fetched: number, missing: number, relabeled: number }>}
 */
export async function loadHistory({
  fetchJson,
  available = () => Infinity,
  older,
  cacheDir,
  maxRequests = HISTORY_MAX_REQUESTS,
  now = new Date(),
  stop = () => false,
  log = () => {},
}) {
  const cache = readHistoryCache(cacheDir)
  const stamp = now.toISOString()
  const records = []
  const cached = []
  let requests = 0
  let fetched = 0
  let missing = 0
  let relabeled = 0
  let ok = true
  const canSpend = (n) => ok && requests + n <= maxRequests && available() >= n && !stop()
  const failed = (id, err) => {
    log(`Match history: tournament ${id} failed (${err instanceof Error ? err.message : String(err)}); using the history we have`)
    ok = false
  }
  const newestFirst = [...older].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  for (const t of newestFirst) {
    const hit = cache.get(t.id)
    if (hit) {
      cached.push(records.length)
      records.push(hit)
      continue
    }
    if (!canSpend(2)) {
      missing += 1
      continue
    }
    try {
      requests += 2
      const standings = await fetchJson(`/tournaments/${t.id}/standings`)
      const pairings = await fetchJson(`/tournaments/${t.id}/pairings`)
      if (!Array.isArray(standings) || !Array.isArray(pairings)) throw new Error('not an array')
      const record = compactTournament(t, standings, pairings, stamp)
      if (cacheDir) writeHistoryRecord(cacheDir, record)
      records.push(record)
      fetched += 1
    } catch (err) {
      failed(t.id, err)
      missing += 1
    }
  }
  const staleBefore = now.getTime() - RELABEL_AFTER_DAYS * 86400e3
  const stale = cached.filter((i) => labelTime(records[i]) < staleBefore).sort((a, b) => labelTime(records[a]) - labelTime(records[b]))
  for (const i of stale) {
    if (!canSpend(1)) break
    const r = records[i]
    try {
      requests += 1
      const standings = await fetchJson(`/tournaments/${r.id}/standings`)
      if (!Array.isArray(standings)) throw new Error('not an array')
      const fresh = relabelRecord(r, standings, stamp)
      if (!fresh) log(`Match history: tournament ${r.id}'s fresh standings label fewer players; keeping its old deck labels`)
      const next = fresh ?? { ...r, labeledAt: stamp }
      if (cacheDir) writeHistoryRecord(cacheDir, next)
      records[i] = next
      if (fresh) relabeled += 1
    } catch (err) {
      failed(r.id, err)
    }
  }
  return { records, fetched, missing, relabeled }
}

/** Weight of a match `ageDays` old; every match counts fully without a half-life. */
export function recencyWeight(ageDays, halfLife = HISTORY_HALF_LIFE_DAYS) {
  if (halfLife == null || !(halfLife > 0) || !Number.isFinite(halfLife)) return 1
  return Math.pow(0.5, Math.max(0, ageDays) / halfLife)
}
