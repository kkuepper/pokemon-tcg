// Build-time: fetch Limitless Play POCKET tournaments and write
// public/meta-decks.json, public/deck-pages/* and public/sitemap.xml.
// API base: https://play.limitlesstcg.com/api (see https://docs.limitlesstcg.com/developer)
//
// All or nothing (scripts/metaDeckRefresh.js): if any request still fails
// after retries, a response is malformed, or the tournament list looks
// truncated, the previous files stay exactly as they are and this exits with
// code 1. A smaller result (a quiet week, fewer deck pages than last time) is
// not a failure and replaces the files.
//
// Environment:
//   LIMITLESS_OFFLINE=1 skips the fetch and keeps the committed data (exit 0),
//     e.g. to build while Limitless is down:  LIMITLESS_OFFLINE=1 npm run build
//   LIMITLESS_MIN_TOURNAMENTS (default 3): fewest eligible tournaments in the
//     sample window before the list counts as truncated and the run fails.
//     0 disables that check; zero tournaments in the window still fails.
//   LIMITLESS_REFRESH_BUDGET_MS (default 600000 = 10 min): wall-clock budget
//     for the whole refresh. Past it the run fails, keeps every file and exits 1.
//   LIMITLESS_HISTORY_BACKFILL=1 lets deck strength's match history cache
//     (scripts/matchHistory.js) fill even if that means waiting out the rate
//     limit: ~5 min per 20 tournaments, so give it a larger budget, e.g.
//     LIMITLESS_HISTORY_BACKFILL=1 LIMITLESS_REFRESH_BUDGET_MS=2400000

import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createFetchJson } from './limitlessFetch.js'
import { MIN_TOURNAMENTS, REFRESH_BUDGET_MS, refreshMetaDecks, refreshPaths } from './metaDeckRefresh.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * A non-negative whole number from the environment, or the fallback when
 * unset/blank. Throws on anything else, including "3.5", "3e2", "0x10" or "-1".
 */
export function envInteger(value, fallback, name = 'value') {
  if (value == null || String(value).trim() === '') return fallback
  const str = String(value).trim()
  const n = Number(str)
  if (!/^\d+$/.test(str) || !Number.isSafeInteger(n)) throw new Error(`${name} must be a non-negative whole number, got "${value}"`)
  return n
}

/**
 * @returns {Promise<number>} the exit code
 */
export async function runBuildMetaDecks({
  env = process.env,
  paths = refreshPaths(root),
  fetchJson = null,
  now = new Date(),
  log = console.log,
  error = console.error,
} = {}) {
  if (env.LIMITLESS_OFFLINE === '1') {
    log('LIMITLESS_OFFLINE=1: skipping the Limitless fetch; keeping the committed meta deck data.')
    return 0
  }
  let minTournaments
  let budgetMs
  try {
    minTournaments = envInteger(env.LIMITLESS_MIN_TOURNAMENTS, MIN_TOURNAMENTS, 'LIMITLESS_MIN_TOURNAMENTS')
    budgetMs = envInteger(env.LIMITLESS_REFRESH_BUDGET_MS, REFRESH_BUDGET_MS, 'LIMITLESS_REFRESH_BUDGET_MS')
  } catch (err) {
    error(`Meta deck refresh not started: ${err instanceof Error ? err.message : String(err)}. No files written.`)
    return 1
  }
  try {
    const result = await refreshMetaDecks({
      fetchJson: fetchJson ?? createFetchJson({ delayMs: Number(env.LIMITLESS_REQUEST_DELAY_MS || 150) }),
      paths,
      now,
      maxListPages: Number(env.LIMITLESS_MAX_LIST_PAGES || 30),
      minTournaments,
      budgetMs,
      historyBackfill: env.LIMITLESS_HISTORY_BACKFILL === '1',
      log,
    })
    if (result.ok) return 0
    error(
      `Meta deck refresh failed: ${result.reason}.\n` +
        'Kept public/meta-decks.json, public/deck-pages/ and public/sitemap.xml unchanged. ' +
        'Retry later, or build with LIMITLESS_OFFLINE=1 to use the committed data.',
    )
  } catch (err) {
    error(`Meta deck refresh crashed (no files written): ${err instanceof Error ? err.stack : String(err)}`)
  }
  return 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBuildMetaDecks().then((code) => {
    // On failure, exit right away: a request abandoned at the time budget may
    // still have a retry sleep pending, and that must not hold the build up.
    if (code !== 0) process.exit(code)
    process.exitCode = code
  })
}
