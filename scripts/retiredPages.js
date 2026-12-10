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
// dist/deck-pages/retired.json, and the next build reads it back:
//
//   retired decks = seed (scripts/retiredDeckSlugs.json, from git history)
//                 ∪ published retired.json decks
//                 ∪ (slugs live on the published site − slugs of this build)
//                 − slugs of this build                (a deck that returns
//                                                       gets its page back)
//   retired card slugs = published retired.json cards
//                 ∪ card URLs in the published sitemap.xml whose card (by id)
//                   now has a different slug
//
// "Live on the published site" is the published deck-pages/index.json plus
// the `live` list in the published retired.json (either one is enough).
//
// Fetch failures (fetchPublishedState: up to 3 attempts per file, 1 s and 3 s
// apart, 15 s timeout, capped body size). Each file is judged on its own:
//   - index.json, sitemap.xml: best effort. A failure only means this build
//     notices fewer new retirements; nothing already recorded is lost (the
//     previous build's live decks are also in retired.json's `live`).
//   - retired.json, HTTP 404: the file does not exist yet (first deploy with
//     retired pages). Start from the seed list.
//   - retired.json, anything else (5xx, 403, network error, timeout, body over
//     the cap, malformed JSON, no decks list): the build FAILS
//     (RetiredStateUnavailable). The slugs it holds exist nowhere else: the
//     weekly cron never commits, so the repo has no copy, and the seed list
//     only covers what was retired when it was written. Building on would
//     publish a shorter retired.json, and the next build would read that one
//     back, so the loss would be permanent. Failing keeps the previous
//     deployment, and its retired.json, live; the run can be re-run.
//     Alternatives considered: a committed copy as a floor goes stale between
//     commits (the cron does not commit), and a "degraded" marker cannot bring
//     back slugs the published file no longer has. A push deploy only fails
//     here when GitHub Pages itself is down for all three attempts, which is
//     when the Pages deploy would likely fail anyway.
// planRetiredPages also checks the result: every published deck slug is in
// the new retired.json unless it is live again or the cap pushed it out.
//
// The cron needs no workflow change: retired.json is a build output like the
// deck pages, so every deploy (cron or push) publishes it.
//
// Environment: RETIRED_PAGES_OFFLINE=1 skips the fetches (seed + this build's
// data only). For local builds only: that retired.json is seed-only, so
// prerender refuses it in GitHub Actions. LIMITLESS_OFFLINE is deliberately
// not honoured: the deploy workflow sets it on every build step (it only
// means "don't call Limitless"), and skipping here would stop the state from
// carrying forward.
// LIVE_SITE_URL overrides the site fetched from (as in restoreLiveMeta.js).

import { readFileSync } from 'fs'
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

export const SEED_SLUGS = JSON.parse(readFileSync(new URL('./retiredDeckSlugs.json', import.meta.url), 'utf8')).slugs

const describeError = (err) => (err instanceof Error ? err.message : String(err))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** RETIRED_PAGES_OFFLINE=1: no fetches. */
export function skipLiveFetch(env = process.env) {
  return env.RETIRED_PAGES_OFFLINE === '1'
}

/**
 * The published retired.json could not be read for a reason other than 404.
 * Thrown by planRetiredPages so the build fails and the deployed site, with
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

/** A fetched file: { status: 'ok', value } | { status: 'missing' } (HTTP 404) | { status: 'failed', error }. */
const ok = (value) => ({ status: 'ok', value })
const failed = (error) => ({ status: 'failed', error })

/**
 * What the published site says, each file read and judged on its own:
 *   {
 *     retired: { decks, cards, live } | null,
 *     retiredStatus: 'ok' | 'missing' | 'failed', retiredError?: string,
 *     liveDeckSlugs: string[] | null, liveCardSlugs: string[] | null,
 *   }
 * Every file gets up to 1 + retryDelaysMs.length attempts. 'missing' is an
 * HTTP 404 (never retried: the file does not exist yet, i.e. the first deploy
 * with retired pages). Anything else that is not a usable file is 'failed':
 * other HTTP statuses, network errors, timeouts, a body over the cap,
 * malformed JSON or an unexpected shape. For index.json and the sitemap,
 * 'missing' and 'failed' both just give null (best effort, see the top);
 * for retired.json planRetiredPages refuses to build on 'failed'.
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
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

  const [retiredFile, indexFile, sitemapFile] = await Promise.all([
    load(
      RETIRED_STATE_FILE,
      maxJsonBytes,
      json((v) => {
        // decks is what must never shrink: without a decks array the file is not usable.
        if (!isObject(v) || !Array.isArray(v.decks)) throw new Error('unexpected shape (no decks list)')
        return {
          decks: rows(v.decks, (r) => typeof r.slug === 'string' && DECK_SLUG.test(r.slug)),
          cards: rows(v.cards, (r) => typeof r.from === 'string' && CARD_SLUG.test(r.from)),
          live: Array.isArray(v.live) ? v.live.filter((s) => typeof s === 'string' && DECK_SLUG.test(s)) : [],
        }
      }),
    ),
    load(
      'deck-pages/index.json',
      maxJsonBytes,
      json((v) => {
        if (!isObject(v) || !Array.isArray(v.decks)) throw new Error('unexpected shape (no decks list)')
        return v.decks.map((d) => d?.slug).filter((s) => typeof s === 'string' && DECK_SLUG.test(s))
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
    liveDeckSlugs: indexFile.status === 'ok' ? indexFile.value : null,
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
 * published state: { deckRedirects, cardRedirects, stateJson, summary }.
 *
 * Throws RetiredStateUnavailable when the published retired.json could not be
 * read for any reason but a 404 (or fetchState itself throws, or reports no
 * clear 404): building on would publish a retired.json without the slugs only
 * that file remembers. See the top of this file.
 * @param {{ cards: any[], liveDecks: any[], seed?: string[], skip?: boolean,
 *           fetchState?: () => Promise<any>, now?: Date, warn?: (m: string) => void }} opts
 */
export async function planRetiredPages({ cards, liveDecks, seed = SEED_SLUGS, skip = false, fetchState = () => fetchPublishedState(), now = new Date(), warn = console.warn }) {
  let published = { retired: null, retiredStatus: 'missing', liveDeckSlugs: null, liveCardSlugs: null }
  if (!skip) {
    let fetched
    try {
      fetched = await fetchState()
    } catch (err) {
      throw new RetiredStateUnavailable(`retired pages: reading the published state failed (${describeError(err)})`)
    }
    // Only an explicit 404 lets a build start over from the seed list; a
    // missing or unknown status with no retired state counts as a failure.
    const status = fetched?.retired ? 'ok' : fetched?.retiredStatus === 'missing' ? 'missing' : 'failed'
    if (status === 'failed') {
      throw new RetiredStateUnavailable(
        `retired pages: the published ${RETIRED_STATE_FILE} could not be read (${fetched?.retiredError ?? 'no state returned'}). ` +
          'Refusing to build: a new retired.json would drop the retired deck URLs only that file remembers. ' +
          'The deployed site is unchanged; re-run the deploy once the site answers (a 404 there is fine and starts from the seed list).',
      )
    }
    published = { ...published, ...fetched, retiredStatus: status }
    if (status === 'missing') warn(`⚠ retired pages: no published ${RETIRED_STATE_FILE} (HTTP 404, first deploy with retired pages?); starting from the seed list`)
  }
  const today = now.toISOString().slice(0, 10)
  const currentSlugs = liveDecks.map((d) => d.slug)
  const decks = accumulateRetiredDecks({ seed, published: published.retired, liveDeckSlugs: published.liveDeckSlugs, currentSlugs, today })
  assertNoDeckLost(published.retired, decks, currentSlugs)
  const cardRenames = accumulateCardRenames({ published: published.retired, liveCardSlugs: published.liveCardSlugs, cards, today })
  const deckRedirects = deckRedirectsFor(decks, liveDecks)
  const mark = (v) => (v ? '✓' : '✗')
  const sources = skip
    ? 'seed only (RETIRED_PAGES_OFFLINE=1)'
    : `retired.json ${published.retiredStatus === 'ok' ? '✓' : '404'}, index.json ${mark(published.liveDeckSlugs)}, sitemap.xml ${mark(published.liveCardSlugs)}`
  return {
    deckRedirects,
    cardRedirects: cardRenames.map(({ from, id }) => ({ from, id })),
    stateJson: retiredStateJson({ decks, cards: cardRenames, live: currentSlugs, generatedAt: now.toISOString() }),
    summary: `${deckRedirects.length} retired deck URL(s), ${cardRenames.length} renamed card URL(s) from the published state (${sources})`,
  }
}

/**
 * The invariant behind all of the above: every deck slug of the published
 * retired.json is in the new one, unless it is live again in this build or
 * the cap pushed it out (only when the new list is full).
 */
function assertNoDeckLost(published, decks, currentSlugs) {
  if (!published) return
  const kept = new Set(decks.map((d) => d.slug))
  const current = new Set(currentSlugs)
  const lost = published.decks.map((d) => d.slug).filter((s) => !kept.has(s) && !current.has(s))
  if (lost.length > 0 && decks.length < RETIRED_CAP) {
    throw new Error(`retiredPages: the new retired.json would drop ${lost.slice(0, 5).join(', ')}`)
  }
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
