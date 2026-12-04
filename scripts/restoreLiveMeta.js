// Deploy fallback: when the Limitless refresh failed on a push or manual run,
// put the meta deck snapshot that is live on GitHub Pages back into the
// working tree, if it is newer than the committed one, before the
// LIMITLESS_OFFLINE=1 build.
//
// Why: the weekly cron deploys a fresh Limitless snapshot without committing
// it. Without this step, a later push that cannot reach Limitless would deploy
// the older committed public/meta-decks.json, public/deck-pages/* and sitemap
// over that newer live snapshot, rolling the live meta back.
//
// What it does (CI working tree only, never a commit):
//   1. GET <site>/meta-decks.json and compare its fetchedAt with the committed
//      public/meta-decks.json. Not newer → keep the committed data.
//   2. GET <site>/deck-pages/index.json and every <site>/deck-pages/<slug>.json
//      it lists.
//   3. Check the lot with validateSnapshot() (scripts/metaSnapshot.js), the
//      same checks the Limitless refresh runs before it writes a snapshot.
//   4. Only then replace the files with writeSnapshot(), as the refresh does:
//      the pages, the index, public/meta-decks.json, and public/sitemap.xml
//      rebuilt with buildSitemap() from the restored index plus this run's
//      public/cards.json (so this build's card URLs stay current). Committed
//      page files the live snapshot does not list are deleted.
// Any fetch failure, malformed JSON or failed check keeps every committed
// file untouched. Either way it prints a ::warning:: naming the source used
// (live snapshot or committed data) and why, and exits 0; it exits 1 only if
// it crashed, and the workflow then resets the files from git.
//
// Environment: LIVE_SITE_URL overrides the site (default SITE_URL in seoMeta.js).

import { existsSync, readFileSync, appendFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { refreshPaths } from './metaDeckRefresh.js'
import { DECK_SLUG, snapshotTime, validateSnapshot, writeSnapshot } from './metaSnapshot.js'
import { SITE_URL } from './seoMeta.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** A live fetchedAt this far past the clock is treated as malformed, not as "newer". */
export const MAX_CLOCK_SKEW_MS = 24 * 3600_000
const FETCH_TIMEOUT_MS = 30_000

/** GET a URL as text; throws on a network error, timeout or non-2xx status. */
export async function fetchText(url, { fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
  if (!res.ok) throw new Error(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`)
  return res.text()
}

class RestoreFailure extends Error {
  /** @param {'fetch failed' | 'malformed' | 'validation failed'} kind */
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}

const describeError = (err) => (err instanceof Error ? err.message : String(err))

/**
 * @param {{
 *   baseUrl?: string,                         live site incl. base path, no trailing slash
 *   fetchText?: (url: string) => Promise<string>,
 *   paths?: { out: string, cards: string, deckPagesDir: string, sitemap: string },
 *   clock?: () => number,
 *   log?: (msg: string) => void,
 *   warn?: (msg: string) => void,             gets the plain message; the CLI adds ::warning::
 *   summary?: (markdown: string) => void,     one line for the job summary
 * }} opts
 * @returns {Promise<{ source: 'live' | 'committed', reason: string }>}
 */
export async function restoreLiveMeta({
  baseUrl = SITE_URL,
  fetchText: get = (url) => fetchText(url),
  paths = refreshPaths(root),
  clock = Date.now,
  log = console.log,
  warn = (m) => console.log(`::warning::${m}`),
  summary = () => {},
} = {}) {
  const base = baseUrl.replace(/\/+$/, '')
  const committed = readCommitted(paths.out)
  const committedAt = snapshotTime(committed)
  const committedLabel = Number.isNaN(committedAt) ? 'none readable' : committed.fetchedAt

  const keepCommitted = (why) => {
    const reason = `kept the committed meta deck data (fetchedAt ${committedLabel}): ${why}`
    warn(`Meta decks not refreshed (Limitless unavailable); ${reason}.`)
    summary(`⚠️ Meta decks not refreshed (Limitless unavailable); deployed the **committed** data — ${why}.`)
    return { source: 'committed', reason }
  }

  const getJson = async (path) => {
    const url = `${base}/${path}`
    let text
    try {
      text = await get(url)
    } catch (err) {
      throw new RestoreFailure('fetch failed', `fetching ${url} failed — ${describeError(err)}`)
    }
    try {
      return JSON.parse(text)
    } catch {
      throw new RestoreFailure('malformed', `${url} is not valid JSON`)
    }
  }

  let snapshot
  try {
    const payload = await getJson('meta-decks.json')
    const liveAt = snapshotTime(payload)
    if (Number.isNaN(liveAt)) throw new RestoreFailure('malformed', 'the live meta-decks.json has no valid fetchedAt')
    if (liveAt > clock() + MAX_CLOCK_SKEW_MS) throw new RestoreFailure('malformed', `the live meta-decks.json claims a future fetchedAt (${payload.fetchedAt})`)
    if (!(liveAt > committedAt || Number.isNaN(committedAt))) {
      return keepCommitted(`the live snapshot (fetchedAt ${payload.fetchedAt}) is not newer`)
    }

    const index = await getJson('deck-pages/index.json')
    // Slugs become file names: check them before requesting or writing anything.
    const slugs = Array.isArray(index?.decks) ? index.decks.map((d) => d?.slug) : []
    const bad = slugs.find((s) => typeof s !== 'string' || !DECK_SLUG.test(s))
    if (slugs.length === 0) throw new RestoreFailure('validation failed', 'the live deck-pages/index.json lists no decks')
    if (bad !== undefined) throw new RestoreFailure('validation failed', `the live deck-pages/index.json has an invalid slug ${JSON.stringify(bad)}`)

    const pages = new Map()
    for (const slug of new Set(slugs)) pages.set(slug, await getJson(`deck-pages/${slug}.json`))

    const problems = validateSnapshot({ payload, index, pages })
    if (problems.length > 0) throw new RestoreFailure('validation failed', `the live snapshot is inconsistent — ${problems.slice(0, 5).join('; ')}`)
    snapshot = { payload, index, pages }
  } catch (err) {
    if (err instanceof RestoreFailure) return keepCommitted(`live snapshot ${err.kind}: ${err.message}`)
    throw err
  }

  let siteCards
  try {
    siteCards = JSON.parse(readFileSync(paths.cards, 'utf-8'))
    if (!Array.isArray(siteCards)) throw new Error('not an array')
  } catch (err) {
    return keepCommitted(`could not read this run's ${paths.cards} to rebuild the sitemap — ${describeError(err)}`)
  }

  writeSnapshot(paths, { ...snapshot, siteCards })
  const { payload, pages } = snapshot
  const reason = `restored the live snapshot from ${base} (fetchedAt ${payload.fetchedAt}, newer than the committed ${committedLabel})`
  log(`Restored ${base}/meta-decks.json, ${pages.size} deck pages and the deck entries of public/sitemap.xml from the live site.`)
  warn(`Meta decks not refreshed (Limitless unavailable); ${reason}.`)
  summary(`⚠️ Meta decks not refreshed (Limitless unavailable); deployed the **live snapshot** (fetchedAt ${payload.fetchedAt}) instead of the older committed data.`)
  return { source: 'live', reason }
}

function readCommitted(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf-8')) : null
  } catch {
    return null
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY
  restoreLiveMeta({
    baseUrl: process.env.LIVE_SITE_URL || SITE_URL,
    summary: (line) => {
      if (summaryFile) appendFileSync(summaryFile, `${line}\n`)
    },
  }).then(
    () => {
      process.exitCode = 0
    },
    (err) => {
      console.error(`Restoring the live meta deck snapshot crashed: ${err instanceof Error ? err.stack : String(err)}`)
      process.exitCode = 1
    },
  )
}
