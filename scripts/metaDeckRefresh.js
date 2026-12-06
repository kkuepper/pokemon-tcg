// Refresh public/meta-decks.json, public/deck-pages/* and public/sitemap.xml
// from Limitless — all of them or none.
//
// Everything is fetched and built in memory first. The files are only
// written when the refresh is complete and clean:
//   - the tournament list and every tournament's standings and pairings
//     loaded (after retries, see limitlessFetch.js) and were well-formed;
//   - the tournament list itself looks complete: at least MIN_TOURNAMENTS
//     eligible tournaments in the sample window (see below);
//   - at least one deck and one deck page came out, and the snapshot passes
//     validateSnapshot() (scripts/metaSnapshot.js), the same checks a
//     restored live snapshot gets;
//   - it all finished within the time budget (REFRESH_BUDGET_MS, 10 minutes,
//     overridable with LIMITLESS_REFRESH_BUDGET_MS in buildMetaDecks.js),
//     counted from the first Limitless request. Past the budget the run stops
//     waiting, makes no further requests and fails without touching files.
// The number of deck pages is NOT compared with the previous run: a quiet
// week with fewer tournaments, or fewer archetypes passing the sample gate,
// legitimately gives fewer pages and must replace the files.
//
// Tournament gate: zero eligible tournaments always fails (an empty window
// means the list is broken, not that nobody played). Fewer than
// `minTournaments` (default MIN_TOURNAMENTS = 3, overridable with
// LIMITLESS_MIN_TOURNAMENTS in buildMetaDecks.js) also fails, as the list
// looks truncated; minTournaments = 0 turns that half off.
// Otherwise nothing is written or deleted and the result says why; the CLI
// (buildMetaDecks.js) prints it and exits non-zero.

import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import {
  aggregateMetaDecks,
  buildCardIndex,
  SAMPLE_WINDOW_DAYS,
  windowCutoff,
} from './metaDeckStats.js'
import { buildCardResolver, buildDeckPages, dragonEnergyByEntity } from './deckPages.js'
import { tournamentResults } from './multiDeck.js'
import {
  compactTournament,
  HISTORY_BACKFILL_MAX_REQUESTS,
  HISTORY_DAYS,
  HISTORY_MAX_REQUESTS,
  HISTORY_HALF_LIFE_DAYS,
  isSettled,
  isStandardFormat,
  loadHistory,
  pruneHistoryCache,
  unfamiliarFormats,
  writeHistoryRecord,
} from './matchHistory.js'
import { loadFingerprints } from './metaDeckSummary.js'
import { validateSnapshot, writeSnapshot } from './metaSnapshot.js'

export const GAME = 'POCKET'
/** Fewest eligible tournaments in the window before the list counts as truncated. */
export const MIN_TOURNAMENTS = 3
/** Wall-clock budget for the whole refresh, in milliseconds. */
export const REFRESH_BUDGET_MS = 10 * 60_000

class BudgetExceeded extends Error {}

/** A budget for people: whole minutes or seconds when it is a round number, else milliseconds. */
export function formatBudget(ms) {
  if (ms >= 60_000 && ms % 60_000 === 0) return `${ms / 60_000} minute${ms === 60_000 ? '' : 's'}`
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000} s`
  return `${ms} ms`
}

/** Default file locations under the repo root. */
export function refreshPaths(root) {
  const dbDir = resolve(root, 'node_modules/pokemon-tcg-pocket-database/dist')
  return {
    root,
    out: resolve(root, 'public/meta-decks.json'),
    cards: resolve(root, 'public/cards.json'),
    deckPagesDir: resolve(root, 'public/deck-pages'),
    sitemap: resolve(root, 'public/sitemap.xml'),
    dbCards: resolve(dbDir, 'cards.json'),
    dbExtra: resolve(dbDir, 'cards.extra.json'),
    dragonEnergy: resolve(root, 'src/data/dragonEnergy.json'),
    /** Finished tournaments for deck strength (scripts/matchHistory.js); not committed. */
    historyCache: resolve(root, '.cache/limitless-history'),
  }
}

/**
 * Days back to the oldest tournament strength learned from, at most
 * HISTORY_DAYS: what the page claims, so a cold cache isn't shown as five weeks.
 */
export function historySpanDays(tournaments, now) {
  let oldest = now.getTime()
  for (const t of tournaments) {
    const d = Date.parse(t.date)
    if (d < oldest) oldest = d
  }
  return Math.min(HISTORY_DAYS, Math.max(1, Math.ceil((now.getTime() - oldest) / 86400e3)))
}

function readJsonOrNull(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf-8')) : null
  } catch {
    return null
  }
}

/**
 * The eligible (standard format) tournaments in the sample window, and the
 * older ones within `historyDays` for deck strength (list requests only).
 * Throws on a failed request or a malformed list page.
 */
export async function fetchTournamentList(fetchJson, { now = new Date(), maxListPages = 30, historyDays = 0 } = {}) {
  const cutoff = windowCutoff(now, SAMPLE_WINDOW_DAYS)
  const historyCutoff = windowCutoff(now, Math.max(SAMPLE_WINDOW_DAYS, historyDays))
  const tournaments = []
  const older = []
  for (let page = 1; page <= maxListPages; page++) {
    const list = await fetchJson(`/tournaments?game=${GAME}&limit=50&page=${page}`)
    if (!Array.isArray(list)) throw new Error(`tournament list page ${page} is not an array`)
    if (list.length === 0) break
    for (const t of list) {
      if (!t?.id || !t?.date) throw new Error(`tournament list page ${page} has an entry without id/date`)
      if (!isStandardFormat(t)) continue
      const date = new Date(t.date)
      if (date >= cutoff) tournaments.push(t)
      else if (date >= historyCutoff) older.push(t)
    }
    if (new Date(list[list.length - 1].date) < historyCutoff) break
  }
  return { tournaments, older, windowStart: cutoff.toISOString() }
}

/**
 * Standings and pairings for each tournament, multi-deck events split into
 * one row per registered deck and one pairing per game (scripts/multiDeck.js).
 * Throws on the first request that still fails after retries, or on a
 * malformed response (the run fails either way, so no more requests are made).
 */
export async function fetchTournamentDetails(fetchJson, tournaments) {
  const standings = []
  const pairings = []
  const records = []
  for (const [i, t] of tournaments.entries()) {
    const where = `tournament ${t.id} (${i + 1} of ${tournaments.length})`
    let s
    let p
    try {
      s = await fetchJson(`/tournaments/${t.id}/standings`)
      p = await fetchJson(`/tournaments/${t.id}/pairings`)
    } catch (err) {
      throw new Error(`${where}: ${err instanceof Error ? err.message : String(err)}`, { cause: err })
    }
    if (!Array.isArray(s)) throw new Error(`${where}: standings are not an array`)
    if (!Array.isArray(p)) throw new Error(`${where}: pairings are not an array`)
    const results = tournamentResults(s, p)
    standings.push(...results.standings)
    pairings.push(...results.pairings.map((x) => ({ ...x, _date: t.date, _tournament: t.id })))
    records.push(compactTournament(t, s, p))
  }
  return { standings, pairings, records }
}

/**
 * @param {{
 *   fetchJson: (path: string) => Promise<any>,
 *   paths: ReturnType<typeof refreshPaths>,
 *   now?: Date,
 *   maxListPages?: number,
 *   minTournaments?: number,   0 disables the "too few" check; zero tournaments always fails
 *   budgetMs?: number,         wall-clock budget for the whole refresh
 *   historyBackfill?: boolean, fill the match history cache even if that means rate-limit waits
 *   clock?: () => number,      ms timestamp source (tests)
 *   log?: (msg: string) => void,
 * }} opts
 * @returns {Promise<{ ok: true, decks: number, pages: number, tournaments: number } | { ok: false, reason: string }>}
 */
export async function refreshMetaDecks({
  fetchJson,
  paths,
  now = new Date(),
  maxListPages = 30,
  minTournaments = MIN_TOURNAMENTS,
  budgetMs = REFRESH_BUDGET_MS,
  historyBackfill = false,
  clock = Date.now,
  log = console.log,
}) {
  const fail = (reason) => ({ ok: false, reason })
  const started = clock()
  const overBudget = () => clock() - started > budgetMs
  const budgetReason = () =>
    `the refresh exceeded its time budget of ${formatBudget(budgetMs)} (LIMITLESS_REFRESH_BUDGET_MS); stopped without changing any files`
  const fetchFailed = (err) =>
    err instanceof BudgetExceeded || err?.cause instanceof BudgetExceeded ? fail(budgetReason()) : fail(`fetch failed — ${err instanceof Error ? err.message : String(err)}`)

  // No new request once the budget is spent…
  const budgetedFetchJson = (path) => (overBudget() ? Promise.reject(new BudgetExceeded()) : fetchJson(path))
  // …and stop waiting on one that is still retrying or sleeping when it runs out.
  const withinBudget = async (promise) => {
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new BudgetExceeded()), Math.max(0, budgetMs - (clock() - started)))
      timer.unref?.()
    })
    try {
      return await Promise.race([promise, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  let list
  try {
    list = await withinBudget(fetchTournamentList(budgetedFetchJson, { now, maxListPages, historyDays: HISTORY_DAYS }))
  } catch (err) {
    return fetchFailed(err)
  }
  const odd = unfamiliarFormats([...list.tournaments, ...(list.older ?? [])])
  if (odd.length > 0) {
    log(`Counting tournament format${odd.length === 1 ? '' : 's'} ${odd.join(', ')} as standard play (scripts/matchHistory.js NON_STANDARD_FORMATS lists the ones left out)`)
  }
  // Sanity gate on the list itself, before any standings/pairings requests.
  const found = list.tournaments.length
  if (found === 0) return fail(`no eligible Pokémon TCG Pocket tournaments in the last ${SAMPLE_WINDOW_DAYS} days, so the tournament list looks broken`)
  if (found < minTournaments) {
    return fail(
      `only ${found} eligible tournament${found === 1 ? '' : 's'} in the last ${SAMPLE_WINDOW_DAYS} days (minimum ${minTournaments}), ` +
        'so the tournament list looks truncated; set LIMITLESS_MIN_TOURNAMENTS to override',
    )
  }

  let data
  try {
    data = { ...list, ...(await withinBudget(fetchTournamentDetails(budgetedFetchJson, list.tournaments))) }
  } catch (err) {
    return fetchFailed(err)
  }

  // Deck strength also learns from older weeks (scripts/matchHistory.js): keep
  // this window's finished tournaments for later runs, then load the older
  // ones, fetching missing ones only with free request capacity. Best effort.
  const cacheDir = paths.historyCache ?? null
  if (cacheDir) {
    data.tournaments.forEach((t, i) => {
      if (!isSettled(t, now)) return
      try {
        writeHistoryRecord(cacheDir, { ...data.records[i], labeledAt: now.toISOString() })
      } catch (err) {
        log(`Match history: could not cache ${t.id} (${err instanceof Error ? err.message : String(err)})`)
      }
    })
  }
  let history = { records: [], fetched: 0, missing: 0, relabeled: 0 }
  try {
    history = await loadHistory({
      fetchJson: budgetedFetchJson,
      available: !historyBackfill && typeof fetchJson.available === 'function' ? fetchJson.available : undefined,
      maxRequests: historyBackfill ? HISTORY_BACKFILL_MAX_REQUESTS : HISTORY_MAX_REQUESTS,
      older: list.older ?? [],
      cacheDir,
      now,
      stop: () => clock() - started > budgetMs * 0.75,
      log,
    })
  } catch (err) {
    log(`Match history unavailable (${err instanceof Error ? err.message : String(err)}); strength uses this window only`)
  }
  if (cacheDir) {
    try {
      pruneHistoryCache(cacheDir, now)
    } catch {
      // A cache that can't be pruned is only bigger.
    }
  }

  let siteCards
  let built
  let payload
  try {
    siteCards = JSON.parse(readFileSync(paths.cards, 'utf-8'))
    payload = aggregateMetaDecks(
      data.standings,
      data.pairings,
      {
        game: GAME,
        fetchedAt: now.toISOString(),
        tournamentCount: data.tournaments.length,
        sampleWindowStart: data.windowStart,
        source: 'https://play.limitlesstcg.com/',
        docs: 'https://docs.limitlesstcg.com/developer/tournaments',
      },
      buildCardIndex(siteCards),
      { history: history.records, now },
    )
    payload.strengthHistory = {
      days: historySpanDays([...data.tournaments, ...history.records], now),
      halfLifeDays: HISTORY_HALF_LIFE_DAYS,
      tournaments: data.tournaments.length + history.records.length,
      matches: data.records.reduce((n, r) => n + r.matches.length, 0) + history.records.reduce((n, r) => n + r.matches.length, 0),
      missing: history.missing,
    }
    if (payload.decks.length === 0) return fail('tournament data loaded but no categorized decks were found')
    const resolver = buildCardResolver({
      dbCards: JSON.parse(readFileSync(paths.dbCards, 'utf-8')),
      extra: JSON.parse(readFileSync(paths.dbExtra, 'utf-8')),
      siteCards,
    })
    const dragon = readJsonOrNull(paths.dragonEnergy) ?? {}
    built = buildDeckPages({
      standings: data.standings,
      pairings: data.pairings,
      payload,
      resolver,
      siteCards,
      fingerprints: loadFingerprints(paths.root),
      dragonEnergy: dragonEnergyByEntity(dragon, resolver),
    })
  } catch (err) {
    return fail(`building the deck data failed — ${err instanceof Error ? err.message : String(err)}`)
  }
  const { index, pages, slugs } = built
  if (pages.size === 0) return fail('no deck pages built')
  if (overBudget()) return fail(budgetReason())

  // Complete and clean: replace the files.
  for (const deck of payload.decks) {
    const slug = slugs.get(deck.id)
    if (slug) deck.slug = slug
  }
  // Same checks as a restored live snapshot (scripts/metaSnapshot.js).
  const problems = validateSnapshot({ payload, index, pages })
  if (problems.length > 0) return fail(`the built deck data is inconsistent — ${problems.slice(0, 5).join('; ')}`)
  writeSnapshot(paths, { payload, index, pages, siteCards })

  const s = index.stats
  log(
    `Wrote ${pages.size} deck pages → public/deck-pages (${s.variants} variants from ${s.clusteredLists} 20-card lists; ` +
      `${s.matchesBothDecksKnown}/${s.matches} results with both decks known) and updated public/sitemap.xml`,
  )
  log(
    `Wrote public/meta-decks.json — ${payload.decks.length} decks from ${data.tournaments.length} tournaments in ${SAMPLE_WINDOW_DAYS}d window (${payload.totalDeckEntries} entries)`,
  )
  const sh = payload.strengthHistory
  log(
    `Strength from ${sh.matches} results in ${sh.tournaments} tournaments over ${sh.days}d (${history.records.length} older from the history cache, ` +
      `${history.fetched} fetched for it, ${history.missing} not cached yet, ${history.relabeled} with refreshed deck labels)`,
  )
  return { ok: true, decks: payload.decks.length, pages: pages.size, tournaments: data.tournaments.length }
}
