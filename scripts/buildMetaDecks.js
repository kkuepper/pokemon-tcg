// Build-time: fetch Limitless Play POCKET tournaments and write
// public/meta-decks.json, public/deck-pages/* and public/sitemap.xml.
// API base: https://play.limitlesstcg.com/api (see https://docs.limitlesstcg.com/developer)
//
// All or nothing (scripts/metaDeckRefresh.js): if any request still fails
// after retries, a response is malformed, or the deck page count drops by
// more than 20%, the previous files stay exactly as they are and this exits
// with code 1.
//
// LIMITLESS_OFFLINE=1 skips the fetch and keeps the committed data (exit 0),
// e.g. to build while Limitless is down:  LIMITLESS_OFFLINE=1 npm run build

import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createFetchJson } from './limitlessFetch.js'
import { refreshMetaDecks, refreshPaths } from './metaDeckRefresh.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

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
  try {
    const result = await refreshMetaDecks({
      fetchJson: fetchJson ?? createFetchJson({ delayMs: Number(env.LIMITLESS_REQUEST_DELAY_MS || 150) }),
      paths,
      now,
      maxListPages: Number(env.LIMITLESS_MAX_LIST_PAGES || 30),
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
    process.exitCode = code
  })
}
