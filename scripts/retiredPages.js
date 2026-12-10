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
// the `live` list in the published retired.json (either one is enough). Fetches
// are best effort with a timeout: any failure only means this build carries
// forward less state, it never fails the build. The cron needs no workflow
// change: retired.json is a build output like the deck pages, so every deploy
// (cron or push) publishes it.
//
// Environment: RETIRED_PAGES_OFFLINE=1 skips the fetches (seed + this build's
// data only). LIMITLESS_OFFLINE is deliberately not honoured: the deploy
// workflow sets it on every build step (it only means "don't call Limitless"),
// and skipping here would stop the state from carrying forward.
// LIVE_SITE_URL overrides the site fetched from (as in restoreLiveMeta.js).

import { readFileSync } from 'fs'
import { bestDeckMatch } from '../src/utils/deckMatch.js'
import { cardToSlug, deckPagePath, pageUrl, SITE_URL, uniqueCards } from './seoMeta.js'

/** Most entries kept per list in retired.json; the oldest go first. */
export const RETIRED_CAP = 500
/** Published state, relative to the site root (and to dist/). */
export const RETIRED_STATE_FILE = 'deck-pages/retired.json'
export const FETCH_TIMEOUT_MS = 15_000

const DECK_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const CARD_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)+$/

export const SEED_SLUGS = JSON.parse(readFileSync(new URL('./retiredDeckSlugs.json', import.meta.url), 'utf8')).slugs

const describeError = (err) => (err instanceof Error ? err.message : String(err))

/** RETIRED_PAGES_OFFLINE=1: no fetches. */
export function skipLiveFetch(env = process.env) {
  return env.RETIRED_PAGES_OFFLINE === '1'
}

/** Rows of a published retired.json list that pass `valid`; anything else → []. */
function rows(list, valid) {
  return Array.isArray(list) ? list.filter((r) => r && typeof r === 'object' && valid(r)) : []
}
const sinceOf = (r) => (typeof r.since === 'string' ? r.since : null)

/**
 * What the published site says, each part independently best effort:
 * { retired: { decks, cards, live } | null, liveDeckSlugs: string[] | null, liveCardSlugs: string[] | null }.
 * null = not available (404, network error, timeout, malformed); a warning says why.
 */
export async function fetchPublishedState({ baseUrl = SITE_URL, fetchImpl = globalThis.fetch, timeoutMs = FETCH_TIMEOUT_MS, warn = console.warn } = {}) {
  const base = baseUrl.replace(/\/+$/, '')
  const get = async (path) => {
    const url = `${base}/${path}`
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.text()
    } catch (err) {
      warn(`⚠ retired pages: ${url} not available (${describeError(err)})`)
      return null
    }
  }
  const getJson = async (path) => {
    const text = await get(path)
    if (text === null) return null
    try {
      return JSON.parse(text)
    } catch {
      warn(`⚠ retired pages: ${base}/${path} is not valid JSON, ignored`)
      return null
    }
  }
  const [retiredJson, indexJson, sitemap] = await Promise.all([getJson(RETIRED_STATE_FILE), getJson('deck-pages/index.json'), get('sitemap.xml')])

  let retired = null
  if (retiredJson && typeof retiredJson === 'object' && !Array.isArray(retiredJson)) {
    retired = {
      decks: rows(retiredJson.decks, (r) => typeof r.slug === 'string' && DECK_SLUG.test(r.slug)),
      cards: rows(retiredJson.cards, (r) => typeof r.from === 'string' && CARD_SLUG.test(r.from)),
      live: Array.isArray(retiredJson.live) ? retiredJson.live.filter((s) => typeof s === 'string' && DECK_SLUG.test(s)) : [],
    }
  } else if (retiredJson !== null) {
    warn(`⚠ retired pages: ${base}/${RETIRED_STATE_FILE} has an unexpected shape, ignored`)
  }

  let liveDeckSlugs = null
  if (indexJson && Array.isArray(indexJson.decks)) {
    liveDeckSlugs = indexJson.decks.map((d) => d?.slug).filter((s) => typeof s === 'string' && DECK_SLUG.test(s))
  } else if (indexJson !== null) {
    warn(`⚠ retired pages: ${base}/deck-pages/index.json has no decks list, ignored`)
  }

  let liveCardSlugs = null
  if (sitemap !== null) {
    // Card URLs are one path segment under the site; the sitemap always uses SITE_URL.
    const loc = new RegExp(`<loc>${SITE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([a-z0-9-]+)</loc>`, 'g')
    liveCardSlugs = [...sitemap.matchAll(loc)].map((m) => m[1]).filter((s) => CARD_SLUG.test(s))
  }
  return { retired, liveDeckSlugs, liveCardSlugs }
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
 * refresh and location.replace to the target deck (or /meta-decks), plus a
 * visible link. Served with HTTP 200 (GitHub Pages can't send a 301); the
 * canonical is what tells Google where the page went.
 */
export function deckRedirectHtml({ to, name }) {
  const target = pageUrl(to ? deckPagePath(to) : '/meta-decks')
  const url = escapeHtml(target)
  const label = escapeHtml(to ? `${name ?? to} deck` : 'the current meta decks')
  const title = escapeHtml(to ? `${name ?? to} Deck — Pokémon TCG Pocket` : 'Pokémon TCG Pocket Meta Decks')
  const js = JSON.stringify(target).replace(/</g, '\\u003c')
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <link rel="canonical" href="${url}" />
    <meta http-equiv="refresh" content="0;url=${url}" />
    <script>location.replace(${js})</script>
  </head>
  <body>
    <p>This deck page has moved: <a href="${url}">${label}</a></p>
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
 * @param {{ cards: any[], liveDecks: any[], seed?: string[], skip?: boolean,
 *           fetchState?: () => Promise<any>, now?: Date, warn?: (m: string) => void }} opts
 */
export async function planRetiredPages({ cards, liveDecks, seed = SEED_SLUGS, skip = false, fetchState = () => fetchPublishedState(), now = new Date(), warn = console.warn }) {
  let published = { retired: null, liveDeckSlugs: null, liveCardSlugs: null }
  if (!skip) {
    try {
      published = { ...published, ...(await fetchState()) }
    } catch (err) {
      warn(`⚠ retired pages: reading the published state failed (${describeError(err)}); using the seed list only`)
    }
  }
  const today = now.toISOString().slice(0, 10)
  const currentSlugs = liveDecks.map((d) => d.slug)
  const decks = accumulateRetiredDecks({ seed, published: published.retired, liveDeckSlugs: published.liveDeckSlugs, currentSlugs, today })
  const cardRenames = accumulateCardRenames({ published: published.retired, liveCardSlugs: published.liveCardSlugs, cards, today })
  const deckRedirects = deckRedirectsFor(decks, liveDecks)
  const sources = skip ? 'seed only (RETIRED_PAGES_OFFLINE=1)' : `retired.json ${published.retired ? '✓' : '✗'}, index.json ${published.liveDeckSlugs ? '✓' : '✗'}, sitemap.xml ${published.liveCardSlugs ? '✓' : '✗'}`
  return {
    deckRedirects,
    cardRedirects: cardRenames.map(({ from, id }) => ({ from, id })),
    stateJson: retiredStateJson({ decks, cards: cardRenames, live: currentSlugs, generatedAt: now.toISOString() }),
    summary: `${deckRedirects.length} retired deck URL(s), ${cardRenames.length} renamed card URL(s) from the published state (${sources})`,
  }
}

const PLACEHOLDER = 'var deckMatch = null // DECK_MATCH'

/**
 * dist/404.html with src/utils/deckMatch.js inlined in place of the
 * placeholder, as `var deckMatch = { bestDeckMatch }`. The module stays the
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
  return html.replace(PLACEHOLDER, () => `var deckMatch = (function () {\n${indented}\n        return { bestDeckMatch: bestDeckMatch }\n      })()`)
}
