// Redirect pages for URLs that used to have a page and no longer do:
//
//   /meta-decks/<slug>  deck pages: the weekly Limitless refresh drops decks
//                       that fell out of the meta, and their URLs (some rank
//                       well on Google) would answer with the SPA 404.
//   /<card-slug>        card pages whose slug changed because the card
//                       database renamed the card (same id, new name). The
//                       hand-kept list in slugRedirects.js covers past renames;
//                       this catches later ones without a code change.
//
// prerender.js writes a small static page at each such URL (deckRedirectHtml
// here, redirectHtml in slugRedirects.js for cards): canonical + meta refresh +
// location.replace to the best live page. GitHub Pages is static hosting and
// cannot send a 301, so these answer HTTP 200; Google treats a canonical plus
// an instant meta refresh as a (soft) redirect and moves the ranking over.
//
// Which URLs are retired. The weekly cron deploys its Limitless snapshot
// without committing it, so the repo never sees most retired slugs. The state
// therefore lives on the published site: every build publishes
// dist/deck-pages/retired.json, and the next build reads it back. The deploy
// workflow also keeps a copy of the last successful build's file in
// actions/cache (RETIRED_STATE_CACHE), and the repo has a snapshot
// (scripts/retiredState.seed.json, its deck slugs = SEED_SLUGS) as a floor:
//
//   earlier state = published retired.json ∪ cached copy ∪ committed snapshot
//                   (whichever are available, mergeRetiredStates)
//   retired decks = earlier state's decks
//                 ∪ (slugs live on the published site − slugs of this build)
//                 − slugs of this build                (a deck that returns
//                                                       gets its page back)
//   retired card slugs = earlier state's cards
//                 ∪ card URLs in the published sitemap.xml whose card (by id)
//                   now has a different slug
//
// "Live on the published site" is the published deck-pages/index.json plus
// the `live` list of the earlier state (either one is enough).
//
// Build data vs the site (publishedLiveToKeep). The rule above assumes this
// build's decks are at least as new as the site's: only then does "live there,
// not in this build" mean the deck dropped out. So it only applies when that is
// shown: this build's deck-pages/index.json fetchedAt is the same as or later
// than the published one (or nothing was live before: first deploy, no state).
//   - Older (a build of the committed snapshot, locally or as a deploy's last
//     fallback): every deck live on the site (published index.json, or the
//     earlier state's `live`) is treated as live: not retired, no redirect
//     page, listed in the new `live`.
//   - Can't tell (index.json unreadable, or either fetchedAt missing or not a
//     date): the same, except that a slug the earlier state already lists as
//     retired stays retired. The earlier `live` slugs are carried forward
//     unchanged rather than retired.
// Either way a deck carried in `live` that really has dropped out is retired
// by the next build that is shown to be at least as new as the site.
//
// Fetch failures (fetchPublishedState: up to 3 attempts per file, 1 s and 3 s
// apart, 15 s timeout, capped body size). Each file is judged on its own:
//   - index.json, sitemap.xml: best effort. A failure only means this build
//     notices fewer new retirements; nothing already recorded is lost (the
//     previous build's live decks are also in retired.json's `live`, and are
//     carried forward, not retired, while the dates can't be compared).
//   - retired.json, HTTP 404: the file does not exist yet (first deploy with
//     retired pages). Start from the cached copy if there is one, else the
//     seed list and snapshot.
//   - retired.json, anything else (5xx, 403, network error, timeout, body over
//     the cap, malformed JSON, no decks list): build on the cached copy, with
//     a warning. It is the state of the last successful build, so at least as
//     new as the published file unless that build's deploy failed, and the
//     union with the snapshot never drops a slug either of them has.
//   - retired.json failed AND no usable cache (none restored, unreadable,
//     wrong shape): the build FAILS (RetiredStateUnavailable). The slugs the
//     published file holds exist nowhere else (the snapshot only covers what
//     was retired when it was committed); building on would publish a shorter
//     retired.json, and the next build would read that one back, so the loss
//     would be permanent. Failing keeps the previous deployment, and its
//     retired.json, live; the run can be re-run. With the cache this needs the
//     site down for all three attempts and the cache evicted or broken.
// planRetiredPages also checks the result (assertNoDeckLost): every deck slug
// of the earlier state is in the new retired.json unless it is live again, or
// the cap evicted it, which it may only do oldest-first (logged).
//
// Workflow: retired.json is a build output like the deck pages, so every
// deploy (cron or push) publishes it; deploy.yml restores the cache before
// the build and saves dist/deck-pages/retired.json after a successful one.
//
// Environment: RETIRED_PAGES_OFFLINE=1 skips the fetches (snapshot, seed, the
// cache if RETIRED_STATE_CACHE is set, and this build's data). For local
// builds only: the published file is the newest state and the cache may be
// older or evicted, so prerender refuses it in GitHub Actions.
// LIMITLESS_OFFLINE is deliberately not honoured: the deploy workflow sets it
// on every build step (it only means "don't call Limitless"), and skipping
// here would stop the state from carrying forward.
// RETIRED_STATE_CACHE: path of the cached retired.json (unset or no file: no
// cache; local builds normally have none).
// LIVE_SITE_URL overrides the site fetched from (as in restoreLiveMeta.js).

import { existsSync, readFileSync, statSync } from 'fs'
import { fileURLToPath } from 'url'
import { bestDeckMatch, deckRedirectTarget, withSearch } from '../src/utils/deckMatch.js'
import { cardToSlug, deckPagePath, pageUrl, SITE_URL, uniqueCards } from './seoMeta.js'

/** Most entries kept per list in retired.json; the oldest go first. */
export const RETIRED_CAP = 500
/** Published state, relative to the site root (and to dist/). */
export const RETIRED_STATE_FILE = 'deck-pages/retired.json'
export const FETCH_TIMEOUT_MS = 15_000
/** Waits between attempts: 3 attempts in all. 404 is final and not retried. */
export const FETCH_RETRY_DELAYS_MS = [1_000, 3_000]
/** Body caps; a larger body (by Content-Length or as streamed) is a failure. */
export const MAX_JSON_BYTES = 5 * 1024 * 1024
export const MAX_SITEMAP_BYTES = 20 * 1024 * 1024

const DECK_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const CARD_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)+$/

/** Committed snapshot of the accumulated state (decks and cards), unioned into every build as a floor. */
export const SEED_STATE_PATH = fileURLToPath(new URL('./retiredState.seed.json', import.meta.url))

const describeError = (err) => (err instanceof Error ? err.message : String(err))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** RETIRED_PAGES_OFFLINE=1: no fetches. */
export function skipLiveFetch(env = process.env) {
  return env.RETIRED_PAGES_OFFLINE === '1'
}

/**
 * The published retired.json could not be read for a reason other than 404,
 * and there is no usable cached copy. Thrown by planRetiredPages so the build fails and the deployed site, with
 * its retired.json, stays as it is (see the comment at the top).
 */
export class RetiredStateUnavailable extends Error {}

/** Body of `res` as text, at most `maxBytes` (Content-Length checked first, then counted while streaming). */
export async function readCappedText(res, maxBytes) {
  const declared = Number(res.headers?.get?.('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel?.().catch(() => {})
    throw new Error(`body too large (Content-Length ${declared} > ${maxBytes} bytes)`)
  }
  if (!res.body?.getReader) {
    const text = await res.text()
    if (Buffer.byteLength(text) > maxBytes) throw new Error(`body too large (> ${maxBytes} bytes)`)
    return text
  }
  const reader = res.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error(`body too large (> ${maxBytes} bytes)`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))).toString('utf8')
}

/** Rows of a published retired.json list that pass `valid`; anything else → []. */
function rows(list, valid) {
  return Array.isArray(list) ? list.filter((r) => r && typeof r === 'object' && valid(r)) : []
}
const sinceOf = (r) => (typeof r.since === 'string' ? r.since : null)
/** A fetched or read file: { status: 'ok', value } | { status: 'missing' } (HTTP 404) | { status: 'failed', error }. */
const ok = (value) => ({ status: 'ok', value })
const failed = (error) => ({ status: 'failed', error })
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * The usable part of a parsed retired.json (published, cached or the
 * committed snapshot): { decks, cards, live }. Rows with an unsafe slug are
 * dropped; a value without a decks list throws (decks is what must never
 * shrink, so such a file is not usable).
 */
export function parseRetiredState(v) {
  if (!isObject(v) || !Array.isArray(v.decks)) throw new Error('unexpected shape (no decks list)')
  return {
    decks: rows(v.decks, (r) => typeof r.slug === 'string' && DECK_SLUG.test(r.slug)),
    cards: rows(v.cards, (r) => typeof r.from === 'string' && CARD_SLUG.test(r.from)),
    live: Array.isArray(v.live) ? v.live.filter((s) => typeof s === 'string' && DECK_SLUG.test(s)) : [],
  }
}

/**
 * A retired.json on disk, judged like the published one:
 * { status: 'ok', value } | { status: 'missing' } (no path given, or no file)
 * | { status: 'failed', error } (unreadable, over the size cap, not JSON, wrong shape).
 */
export function readRetiredStateFile(path, maxBytes = MAX_JSON_BYTES) {
  if (!path || !existsSync(path)) return { status: 'missing' }
  try {
    if (statSync(path).size > maxBytes) throw new Error(`file too large (> ${maxBytes} bytes)`)
    let value
    try {
      value = JSON.parse(readFileSync(path, 'utf8'))
    } catch (err) {
      if (err instanceof SyntaxError) throw new Error('not valid JSON')
      throw err
    }
    return ok(parseRetiredState(value))
  } catch (err) {
    return failed(describeError(err))
  }
}

/** scripts/retiredState.seed.json, parsed; a broken committed file fails loudly. */
export const SEED_STATE = (() => {
  const file = readRetiredStateFile(SEED_STATE_PATH)
  if (file.status !== 'ok') throw new Error(`retiredPages: ${SEED_STATE_PATH} is ${file.status === 'missing' ? 'missing' : `not usable (${file.error})`}`)
  return file.value
})()
/** The snapshot's deck slugs, sorted: the seed list (retired on the published site when committed). */
export const SEED_SLUGS = SEED_STATE.decks.map((d) => d.slug)

/** The earlier of two `since` values; null (seed, date unknown) only if both are. */
const earliest = (a, b) => (a && b ? (a < b ? a : b) : a ?? b ?? null)

/**
 * Union of several retired states (null entries skipped): every deck and card
 * any of them has, with the earliest `since`, and every `live` slug. Each
 * source only ever adds slugs, so the result is never shorter than any of them.
 */
export function mergeRetiredStates(states) {
  const decks = new Map()
  const cards = new Map()
  const live = new Set()
  for (const s of states) {
    if (!s) continue
    for (const r of s.decks ?? []) decks.set(r.slug, { ...decks.get(r.slug), ...r, since: earliest(decks.get(r.slug)?.since ?? null, sinceOf(r)) })
    for (const r of s.cards ?? []) cards.set(r.from, { ...cards.get(r.from), ...r, since: earliest(cards.get(r.from)?.since ?? null, sinceOf(r)) })
    for (const slug of s.live ?? []) live.add(slug)
  }
  const by = (key) => (a, b) => a[key].localeCompare(b[key])
  return { decks: [...decks.values()].sort(by('slug')), cards: [...cards.values()].sort(by('from')), live: [...live].sort() }
}

/**
 * What the published site says, each file read and judged on its own:
 *   {
 *     retired: { decks, cards, live } | null,
 *     retiredStatus: 'ok' | 'missing' | 'failed', retiredError?: string,
 *     liveDeckSlugs: string[] | null, liveFetchedAt: string | null (index.json's fetchedAt),
 *     liveCardSlugs: string[] | null,
 *   }
 * Every file gets up to 1 + retryDelaysMs.length attempts. 'missing' is an
 * HTTP 404 (never retried: the file does not exist yet, i.e. the first deploy
 * with retired pages). Anything else that is not a usable file is 'failed':
 * other HTTP statuses, network errors, timeouts, a body over the cap,
 * malformed JSON or an unexpected shape. For index.json and the sitemap,
 * 'missing' and 'failed' both just give null (best effort, see the top);
 * for retired.json planRetiredPages falls back to the cached copy on
 * 'failed', and refuses to build without one.
 */
export async function fetchPublishedState({
  baseUrl = SITE_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
  retryDelaysMs = FETCH_RETRY_DELAYS_MS,
  wait = sleep,
  maxJsonBytes = MAX_JSON_BYTES,
  maxSitemapBytes = MAX_SITEMAP_BYTES,
  warn = console.warn,
} = {}) {
  const base = baseUrl.replace(/\/+$/, '')
  /** One file, retried; `parse(text)` returns the value or throws (counts as a failed attempt). */
  const load = async (path, maxBytes, parse) => {
    const url = `${base}/${path}`
    let last = null
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      if (attempt > 0) await wait(retryDelaysMs[attempt - 1])
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
        if (res.status === 404) {
          await res.body?.cancel?.().catch(() => {})
          warn(`⚠ retired pages: ${url} not found (HTTP 404)`)
          return { status: 'missing' }
        }
        if (!res.ok) {
          await res.body?.cancel?.().catch(() => {})
          throw new Error(`HTTP ${res.status}`)
        }
        return ok(parse(await readCappedText(res, maxBytes)))
      } catch (err) {
        last = describeError(err)
        const retrying = attempt < retryDelaysMs.length
        warn(`⚠ retired pages: ${url} not available (${last})${retrying ? `; retrying in ${retryDelaysMs[attempt] / 1000}s` : ''}`)
      }
    }
    return failed(last)
  }
  const json = (shape) => (text) => {
    let value
    try {
      value = JSON.parse(text)
    } catch {
      throw new Error('not valid JSON')
    }
    return shape(value)
  }

  const [retiredFile, indexFile, sitemapFile] = await Promise.all([
    load(RETIRED_STATE_FILE, maxJsonBytes, json(parseRetiredState)),
    load(
      'deck-pages/index.json',
      maxJsonBytes,
      json((v) => {
        if (!isObject(v) || !Array.isArray(v.decks)) throw new Error('unexpected shape (no decks list)')
        return {
          slugs: v.decks.map((d) => d?.slug).filter((s) => typeof s === 'string' && DECK_SLUG.test(s)),
          fetchedAt: typeof v.fetchedAt === 'string' ? v.fetchedAt : null,
        }
      }),
    ),
    load('sitemap.xml', maxSitemapBytes, (text) => {
      // Card URLs are one path segment under the site; the sitemap always uses SITE_URL.
      const loc = new RegExp(`<loc>${SITE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([a-z0-9-]+)</loc>`, 'g')
      return [...text.matchAll(loc)].map((m) => m[1]).filter((s) => CARD_SLUG.test(s))
    }),
  ])

  return {
    retired: retiredFile.status === 'ok' ? retiredFile.value : null,
    retiredStatus: retiredFile.status,
    ...(retiredFile.status === 'failed' ? { retiredError: retiredFile.error } : {}),
    liveDeckSlugs: indexFile.status === 'ok' ? indexFile.value.slugs : null,
    liveFetchedAt: indexFile.status === 'ok' ? indexFile.value.fetchedAt : null,
    liveCardSlugs: sitemapFile.status === 'ok' ? sitemapFile.value : null,
  }
}

/** Keep the `cap` newest by `since` (null = oldest), return sorted by `key`. */
function capped(entries, key, cap) {
  let out = entries
  if (out.length > cap) {
    out = [...out]
      .sort((a, b) => (b.since ?? '').localeCompare(a.since ?? '') || a[key].localeCompare(b[key]))
      .slice(0, cap)
  }
  return [...out].sort((a, b) => a[key].localeCompare(b[key]))
}

/**
 * Accumulated retired deck slugs: [{ slug, since }] sorted by slug, at most
 * `cap`. `since` is the date a slug was first seen retired (null for seed
 * entries never seen by a build).
 * @param {{ seed?: string[], published?: { decks: {slug: string, since?: string|null}[], live?: string[] } | null,
 *           liveDeckSlugs?: string[] | null, currentSlugs: string[], today: string, cap?: number }} opts
 */
export function accumulateRetiredDecks({ seed = [], published = null, liveDeckSlugs = null, currentSlugs, today, cap = RETIRED_CAP }) {
  const current = new Set(currentSlugs)
  const out = new Map()
  for (const slug of seed) if (DECK_SLUG.test(slug)) out.set(slug, { slug, since: null })
  for (const r of published?.decks ?? []) out.set(r.slug, { slug: r.slug, since: sinceOf(r) ?? out.get(r.slug)?.since ?? null })
  for (const slug of [...(liveDeckSlugs ?? []), ...(published?.live ?? [])]) {
    if (!current.has(slug) && !out.has(slug) && DECK_SLUG.test(slug)) out.set(slug, { slug, since: today })
  }
  for (const slug of current) out.delete(slug)
  return capped([...out.values()], 'slug', cap)
}

/** Card id part of a card slug, lowercase: charizard-ex-a1-036 → a1-036 (src/utils/slug.ts). */
function slugToId(slug) {
  return slug.split('-').slice(-2).join('-')
}

/**
 * Accumulated renamed card slugs: [{ from, id, since }] sorted by `from`, at
 * most `cap`. Only slugs whose card still exists under a different slug.
 */
export function accumulateCardRenames({ published = null, liveCardSlugs = null, cards, today, cap = RETIRED_CAP }) {
  const byLowerId = new Map(uniqueCards(cards).map((c) => [c.id.toLowerCase(), c]))
  const out = new Map()
  const consider = [...(published?.cards ?? []).map((r) => ({ from: r.from, since: sinceOf(r) })), ...(liveCardSlugs ?? []).map((from) => ({ from, since: null }))]
  for (const { from, since } of consider) {
    if (!CARD_SLUG.test(from)) continue
    const card = byLowerId.get(slugToId(from))
    if (!card || cardToSlug(card) === from) continue
    const prev = out.get(from)
    out.set(from, { from, id: card.id, since: prev?.since ?? since ?? today })
  }
  return capped([...out.values()], 'from', cap)
}

/**
 * What the deck matcher (src/utils/deckMatch.js) uses from a deck page
 * (public/deck-pages/<slug>.json): { slug, name, games, strength, pokemon }.
 * pokemon = the names of the Pokémon cards in its lists, once each.
 */
export function deckMatchFields(page) {
  const pokemon = [...new Set(Object.values(page.cards ?? {}).filter((c) => c?.category === 'pokemon' && typeof c.name === 'string').map((c) => c.name))]
  return { slug: page.slug, name: page.name, games: page.games, strength: typeof page.strength === 'number' ? page.strength : null, pokemon }
}

/**
 * deck-pages/index.json with each row's `pokemon` and `strength` added from
 * its deck page, so 404.html (which only loads the index) ranks candidates
 * exactly as the build's redirect pages do. Rows without a page stay as they
 * are. prerender writes this to dist/ only: the committed index is unchanged,
 * and validateSnapshot (metaSnapshot.js) ignores the extra fields when
 * restoreLiveMeta.js reads it back from the live site.
 */
export function enrichDeckIndex(index, pages) {
  const bySlug = new Map(pages.map((p) => [p.slug, deckMatchFields(p)]))
  return {
    ...index,
    decks: (index.decks ?? []).map((row) => {
      const m = bySlug.get(row?.slug)
      return m ? { ...row, strength: m.strength, pokemon: m.pokemon } : row
    }),
  }
}

/**
 * Deck redirect pages to write: [{ from, to, name }] for every retired slug
 * that is not a live deck in this build. `to` is a live deck slug, or null
 * for /meta-decks; `name` is the target deck's name.
 * @param {{ slug: string }[]} retired
 * @param {{ slug: string, name?: string, games?: number, strength?: number|null, pokemon?: string[] }[]} liveDecks
 */
export function deckRedirectsFor(retired, liveDecks) {
  const byslug = new Map(liveDecks.map((d) => [d.slug, d]))
  const out = []
  for (const { slug } of retired) {
    if (!DECK_SLUG.test(slug)) throw new Error(`retiredPages: unexpected deck slug ${slug}`)
    if (byslug.has(slug)) continue
    const to = bestDeckMatch(slug, liveDecks)
    if (to !== null && !byslug.has(to)) throw new Error(`retiredPages: ${slug} matched ${to}, which is not a live deck`)
    out.push({ from: slug, to, name: to ? byslug.get(to).name ?? to : null })
  }
  return out
}

function escapeHtml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Standalone page at a retired /meta-decks/<from> URL: canonical, instant meta
 * refresh and location.replace to the target deck (or /meta-decks?retired=<from>,
 * which says the deck has retired), plus a visible link. Served with HTTP 200
 * (GitHub Pages can't send a 301); the canonical, without the ?retired note,
 * is what tells Google where the page went. The script runs first and keeps
 * the visitor's ?query (utm_… included) and #hash, which a meta refresh can't;
 * the meta refresh is the no-JS fallback.
 */
export function deckRedirectHtml({ from, to, name }) {
  const canonical = pageUrl(to ? deckPagePath(to) : '/meta-decks')
  const target = deckRedirectTarget(`${SITE_URL}/`, from, to)
  const url = escapeHtml(canonical)
  const refresh = escapeHtml(target)
  const label = escapeHtml(to ? `${name ?? to} deck` : 'the current meta decks')
  const title = escapeHtml(to ? `${name ?? to} Deck — Pokémon TCG Pocket` : 'Pokémon TCG Pocket Meta Decks')
  const js = JSON.stringify(target).replace(/</g, '\\u003c')
  const merge = String(withSearch)
  if (/<\/script/i.test(merge)) throw new Error('retiredPages: withSearch cannot be inlined')
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="canonical" href="${url}" />
    <script>location.replace((${merge})(${js}, location.search, location.hash))</script>
    <meta http-equiv="refresh" content="0;url=${refresh}" />
  </head>
  <body>
    <p>This deck page has moved: <a href="${refresh}">${label}</a></p>
  </body>
</html>
`
}

/** dist/deck-pages/retired.json: the state the next build reads back (fetchPublishedState). */
export function retiredStateJson({ decks, cards, live, generatedAt }) {
  return JSON.stringify({ generatedAt, about: 'Retired URLs this site redirects; read back by the next build (scripts/retiredPages.js).', decks, cards, live: [...live].sort() }, null, 1) + '\n'
}

/**
 * Everything prerender needs, from this build's live decks and cards plus the
 * earlier state: { deckRedirects, cardRedirects, stateJson, summary }.
 *
 * The earlier state is the union (mergeRetiredStates) of whatever is
 * available: the published retired.json (fetchState), the copy the previous
 * deploy run cached (loadCache, RETIRED_STATE_CACHE) and the committed
 * snapshot (floor, scripts/retiredState.seed.json). Which ones may be missing:
 *
 *   published  cache        result
 *   ok         any          published ∪ cache (if valid) ∪ floor
 *   404        ok           cache ∪ floor (warning)
 *   404        none/invalid floor + seed: first deploy (warning)
 *   failed     ok           cache ∪ floor (warning)
 *   failed     none/invalid throws RetiredStateUnavailable
 *
 * "failed" is any answer but 200 or 404 (or fetchState throwing, or a result
 * with no clear 404); an invalid cache file counts as none. The last row is
 * the only case where nothing up to date is known: building on would publish
 * a retired.json without the slugs only those files remember.
 *
 * buildFetchedAt is this build's deck-pages/index.json fetchedAt: unless it
 * is shown to be at least as new as the published one, decks live on the site
 * are not retired (publishedLiveToKeep, returned as keptLive).
 * @param {{ cards: any[], liveDecks: any[], buildFetchedAt?: string | null, seed?: string[], floor?: any, skip?: boolean,
 *           fetchState?: () => Promise<any>, loadCache?: () => any, now?: Date,
 *           warn?: (m: string) => void, cap?: number }} opts
 */
export async function planRetiredPages({
  cards,
  liveDecks,
  buildFetchedAt = null,
  seed = SEED_SLUGS,
  floor = SEED_STATE,
  skip = false,
  fetchState = () => fetchPublishedState(),
  loadCache = () => ({ status: 'missing' }),
  now = new Date(),
  warn = console.warn,
  cap = RETIRED_CAP,
}) {
  let cache
  try {
    cache = loadCache() ?? { status: 'missing' }
  } catch (err) {
    cache = { status: 'failed', error: describeError(err) }
  }
  if (cache.status === 'ok' && !cache.value) cache = { status: 'failed', error: 'no state returned' }
  if (cache.status === 'failed') warn(`⚠ retired pages: the cached ${RETIRED_STATE_FILE} is not usable (${cache.error}); ignoring it`)
  const cached = cache.status === 'ok' ? cache.value : null

  let published = { retired: null, retiredStatus: 'skipped', liveDeckSlugs: null, liveCardSlugs: null }
  if (!skip) {
    let fetched
    try {
      fetched = await fetchState()
    } catch (err) {
      fetched = { retired: null, retiredStatus: 'failed', retiredError: `reading the published state failed: ${describeError(err)}` }
    }
    // Only an explicit 404 means "no published file yet"; a missing or
    // unknown status with no retired state counts as a failure.
    const status = fetched?.retired ? 'ok' : fetched?.retiredStatus === 'missing' ? 'missing' : 'failed'
    if (status === 'failed') {
      const why = fetched?.retiredError ?? 'no state returned'
      if (!cached) {
        throw new RetiredStateUnavailable(
          `retired pages: the published ${RETIRED_STATE_FILE} could not be read (${why}), and there is no usable cached copy ` +
            `(${cache.status === 'failed' ? cache.error : 'none'}). ` +
            'Refusing to build: a new retired.json would drop the retired deck URLs only those files remember. ' +
            'The deployed site is unchanged; re-run the deploy once the site answers (a 404 there is fine and starts from the seed list).',
        )
      }
      warn(`⚠ retired pages: the published ${RETIRED_STATE_FILE} could not be read (${why}); building on the cached copy from an earlier deploy run`)
    } else if (status === 'missing') {
      warn(
        cached
          ? `⚠ retired pages: no published ${RETIRED_STATE_FILE} (HTTP 404), but a cached copy exists; building on that`
          : `⚠ retired pages: no published ${RETIRED_STATE_FILE} (HTTP 404, first deploy with retired pages?); starting from the seed list`,
      )
    }
    published = { ...published, ...fetched, retiredStatus: status }
  }
  const prior = mergeRetiredStates([published.retired, cached, floor])
  const today = now.toISOString().slice(0, 10)
  const buildSlugs = liveDecks.map((d) => d.slug)
  const age = buildAgainstSite({ published, buildFetchedAt })
  const keptLive = publishedLiveToKeep({ published, prior, buildSlugs, buildFetchedAt })
  if (keptLive.length > 0) {
    warn(
      (age.status === 'older'
        ? `⚠ retired pages: this build's deck data (fetchedAt ${buildFetchedAt}) is older than the published site's (${published.liveFetchedAt}); `
        : `⚠ retired pages: can't tell whether this build's deck data is at least as new as the published site's (${age.why}); `) +
        `${keptLive.length} deck(s) live there but not in this build are kept as live, not retired, and get no redirect: ${keptLive.join(', ')}`,
    )
  }
  // Treated as live from here on: not retired, no redirect, listed in `live`.
  const currentSlugs = [...buildSlugs, ...keptLive]
  const decks = accumulateRetiredDecks({ seed, published: prior, liveDeckSlugs: published.liveDeckSlugs, currentSlugs, today, cap })
  assertNoDeckLost(prior, decks, currentSlugs, { cap, warn })
  const cardRenames = accumulateCardRenames({ published: prior, liveCardSlugs: published.liveCardSlugs, cards, today, cap })
  const deckRedirects = deckRedirectsFor(decks, liveDecks)
  // Defensive: accumulateRetiredDecks already drops every slug in currentSlugs,
  // so this can't fire unless that changes. It guards the redirect SOURCE: a
  // redirect page must never be written at the URL of a deck this build treats
  // as live (prerender.js separately refuses to overwrite an existing page, and
  // deckRedirectsFor checks every target is a live deck of this build).
  const kept = new Set(currentSlugs)
  const over = deckRedirects.find((r) => kept.has(r.from))
  if (over) throw new Error(`retiredPages: a redirect page would be written at /meta-decks/${over.from}, a deck URL this build treats as live`)
  const mark = (v) => (v ? '✓' : '✗')
  const liveSource = { ok: '✓', missing: '404', failed: '✗', skipped: 'skipped (RETIRED_PAGES_OFFLINE=1)' }[published.retiredStatus]
  const cacheSource = { ok: '✓', missing: 'none', failed: 'invalid' }[cache.status]
  const sources =
    `published retired.json ${liveSource}, cached copy ${cacheSource}, committed snapshot ${floor ? '✓' : 'none'}` +
    (skip ? '' : `, index.json ${mark(published.liveDeckSlugs)}, sitemap.xml ${mark(published.liveCardSlugs)}`)
  return {
    deckRedirects,
    cardRedirects: cardRenames.map(({ from, id }) => ({ from, id })),
    keptLive,
    stateJson: retiredStateJson({ decks, cards: cardRenames, live: currentSlugs, generatedAt: now.toISOString() }),
    summary:
      `${deckRedirects.length} retired deck URL(s), ${cardRenames.length} renamed card URL(s)` +
      (keptLive.length > 0 ? `, ${keptLive.length} published deck(s) kept live (${age.status === 'older' ? 'build data older than the site' : "can't tell if build data is as new as the site"})` : '') +
      ` (${sources})`,
  }
}

/**
 * How this build's deck data compares with the published site's, by
 * deck-pages/index.json fetchedAt: { status: 'current' | 'older' | 'unknown', why }.
 * 'current' (same instant or later) is the only status under which a deck
 * live on the site but missing from this build may be retired.
 */
export function buildAgainstSite({ published, buildFetchedAt }) {
  const date = (v) => (typeof v === 'string' ? Date.parse(v) : NaN)
  if (!published?.liveDeckSlugs) return { status: 'unknown', why: 'published deck-pages/index.json not read' }
  const site = date(published.liveFetchedAt)
  const build = date(buildFetchedAt)
  if (!Number.isFinite(site)) return { status: 'unknown', why: `published index.json fetchedAt is ${published.liveFetchedAt ? `not a date (${published.liveFetchedAt})` : 'missing'}` }
  if (!Number.isFinite(build)) return { status: 'unknown', why: `this build's fetchedAt is ${buildFetchedAt ? `not a date (${buildFetchedAt})` : 'missing'}` }
  return build < site ? { status: 'older', why: 'build data older than the site' } : { status: 'current', why: 'build data as new as the site or newer' }
}

/**
 * Deck slugs live on the published site that this build has no page for, but
 * must still treat as live (no redirect, not retired, kept in `live`), sorted.
 *
 * A deck live on the site and missing from this build is normally one that
 * just dropped out of the meta: that is how retirements are found, so it is
 * retired. That only holds if this build's deck data is at least as new as
 * the site's (buildAgainstSite 'current'): then nothing is kept.
 *
 * 'older' (a local build of the committed data, or a deploy that fell back to
 * it): the site has newer data that lists those decks, so every slug of the
 * published index.json, and every `live` slug of the earlier state (`prior`:
 * published retired.json ∪ cache ∪ snapshot) that it doesn't list as retired,
 * is kept.
 *
 * 'unknown' (index.json unreadable, or either date missing or unparseable):
 * nothing shows the build is newer, so the same slugs are kept, except any the
 * earlier state lists as retired, which stay retired. With no earlier `live`
 * and no readable index (first deploy) this is [].
 *
 * Carried in `live`, a deck that really has dropped out is retired by the next
 * build that is 'current'.
 */
export function publishedLiveToKeep({ published, prior = published?.retired ?? null, buildSlugs, buildFetchedAt }) {
  const { status } = buildAgainstSite({ published, buildFetchedAt })
  if (status === 'current') return []
  const build = new Set(buildSlugs)
  const retired = new Set((prior?.decks ?? []).map((d) => d.slug))
  const index = published?.liveDeckSlugs ?? []
  const site = new Set([
    // A newer site's index is authoritative even over the earlier retired list.
    ...(status === 'older' ? index : index.filter((s) => !retired.has(s))),
    ...(prior?.live ?? []).filter((s) => !retired.has(s)),
  ])
  return [...site].filter((s) => !build.has(s) && DECK_SLUG.test(s)).sort()
}

/** Order in which capped() evicts: null (seed, date unknown) first, then by date. */
const sinceKey = (r) => r?.since ?? ''

/**
 * The invariant behind all of the above: every deck slug of the earlier state
 * is in the new retired.json, unless it is live again in this build (that is
 * not a loss) or the cap evicted it. The cap may only evict oldest-first: a
 * dropped slug must be no newer (by `since`, null = oldest) than every slug
 * kept. What it evicted is logged.
 */
export function assertNoDeckLost(prior, decks, currentSlugs, { cap = RETIRED_CAP, warn = console.warn } = {}) {
  if (!prior) return
  const kept = new Set(decks.map((d) => d.slug))
  const current = new Set(currentSlugs)
  const lost = prior.decks.filter((d) => !kept.has(d.slug) && !current.has(d.slug))
  if (lost.length === 0) return
  const sample = (list) => list.slice(0, 5).map((d) => d.slug).join(', ') + (list.length > 5 ? ', …' : '')
  if (decks.length < cap) {
    throw new Error(`retiredPages: the new retired.json would drop ${sample(lost)}`)
  }
  const oldestKept = decks.reduce((min, d) => (sinceKey(d) < min ? sinceKey(d) : min), sinceKey(decks[0]))
  const tooNew = lost.filter((d) => sinceKey(d) > oldestKept)
  if (tooNew.length > 0) {
    throw new Error(
      `retiredPages: the ${cap} cap would drop ${sample(tooNew)}, newer than kept entries from ${oldestKept || 'the seed list'}; it may only evict the oldest`,
    )
  }
  warn(`⚠ retired pages: the ${cap}-entry cap dropped ${lost.length} oldest retired deck URL(s): ${lost.map((d) => `${d.slug} (${d.since ?? 'seed'})`).join(', ')}`)
}

const PLACEHOLDER = 'var deckMatch = null // DECK_MATCH'

/**
 * dist/404.html with src/utils/deckMatch.js inlined in place of the
 * placeholder, as `var deckMatch = { bestDeckMatch, deckRedirectTarget, withSearch }`. The module stays the
 * single source: its `export` keywords are dropped and it is wrapped in a
 * function scope.
 */
export function inlineDeckMatch(html, source) {
  const count = html.split(PLACEHOLDER).length - 1
  if (count !== 1) throw new Error(`retiredPages: expected one "${PLACEHOLDER}" in 404.html, found ${count}`)
  if (/<\/script/i.test(source) || /^\s*import\s/m.test(source)) throw new Error('retiredPages: deckMatch.js cannot be inlined (imports or </script)')
  const body = source.replace(/^export (?=function |const )/gm, '')
  if (/^export\b/m.test(body)) throw new Error('retiredPages: deckMatch.js has an export form inlineDeckMatch does not handle')
  const indented = body.trim().split('\n').map((line) => (line ? `        ${line}` : line)).join('\n')
  return html.replace(PLACEHOLDER, () => `var deckMatch = (function () {\n${indented}\n        return { bestDeckMatch: bestDeckMatch, deckRedirectTarget: deckRedirectTarget, withSearch: withSearch }\n      })()`)
}
