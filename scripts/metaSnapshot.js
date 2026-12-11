// One meta deck snapshot: public/meta-decks.json, public/deck-pages/index.json
// and public/deck-pages/<slug>.json, plus the deck entries in
// public/sitemap.xml. Shared by the Limitless refresh (metaDeckRefresh.js) and
// the restore of the live snapshot on the deploy fallback path
// (restoreLiveMeta.js), so both check and write a snapshot the same way.

import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import { buildSitemap } from './seoMeta.js'

/** Slugs as deckPages.js makes them; also keeps a fetched slug from naming a path outside deck-pages/. */
export const DECK_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/**
 * deck-pages/<name>.json files that are not deck pages: the index, and the
 * retired-URL state prerender writes to dist/ (scripts/retiredPages.js). A
 * deck with one of these slugs would overwrite them.
 */
export const RESERVED_DECK_SLUGS = ['index', 'retired']

const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v)

/** Milliseconds of a snapshot's fetchedAt, or NaN when it is missing or not a date. */
export function snapshotTime(payload) {
  return typeof payload?.fetchedAt === 'string' ? Date.parse(payload.fetchedAt) : NaN
}

/**
 * Checks that a snapshot is complete and consistent before anything is
 * written: non-empty decks with a valid fetchedAt, an index whose rows have
 * safe unique slugs, the same slugs on the payload decks as in the index, and
 * a page for every index row (and no other) from the same fetch.
 *
 * Deliberately NOT here: the "tournament list looks truncated" gate, which is
 * about a Limitless list fetch, not about a finished snapshot.
 *
 * @param {{ payload: any, index: any, pages: Map<string, any> }} snapshot
 * @returns {string[]} problems; empty when the snapshot is fine
 */
export function validateSnapshot({ payload, index, pages }) {
  const problems = []
  if (!isObject(payload)) return ['meta-decks.json is not an object']
  if (Number.isNaN(snapshotTime(payload))) problems.push('meta-decks.json has no valid fetchedAt')
  if (!Array.isArray(payload.decks) || payload.decks.length === 0) return [...problems, 'meta-decks.json has no decks']
  if (payload.decks.some((d) => !isObject(d) || typeof d.id !== 'string' || !d.id)) problems.push('meta-decks.json has a deck without an id')

  if (!isObject(index)) return [...problems, 'deck-pages/index.json is not an object']
  if (index.fetchedAt !== payload.fetchedAt) problems.push(`deck-pages/index.json is from ${index.fetchedAt}, meta-decks.json from ${payload.fetchedAt}`)
  if (!Array.isArray(index.decks) || index.decks.length === 0) return [...problems, 'deck-pages/index.json has no decks']
  const rows = new Map()
  for (const row of index.decks) {
    if (!isObject(row) || typeof row.slug !== 'string' || !DECK_SLUG.test(row.slug) || typeof row.id !== 'string') {
      problems.push(`deck-pages/index.json has an invalid row ${JSON.stringify(row)?.slice(0, 80)}`)
    } else if (RESERVED_DECK_SLUGS.includes(row.slug)) {
      problems.push(`deck-pages/index.json has a deck with the reserved slug ${row.slug}`)
    } else if (rows.has(row.slug)) {
      problems.push(`deck-pages/index.json lists ${row.slug} twice`)
    } else {
      rows.set(row.slug, row)
    }
  }

  const deckSlugs = new Map(payload.decks.filter((d) => isObject(d) && d.slug != null).map((d) => [d.slug, d.id]))
  for (const [slug, row] of rows) {
    if (!deckSlugs.has(slug)) problems.push(`meta-decks.json has no deck with slug ${slug}`)
    else if (deckSlugs.get(slug) !== row.id) problems.push(`slug ${slug} is deck ${deckSlugs.get(slug)} in meta-decks.json but ${row.id} in the index`)
  }
  for (const slug of deckSlugs.keys()) if (!rows.has(slug)) problems.push(`deck slug ${slug} is not in deck-pages/index.json`)

  for (const [slug, row] of rows) {
    const page = pages.get(slug)
    if (!isObject(page)) problems.push(`deck-pages/${slug}.json is missing or not an object`)
    else if (page.slug !== slug || page.id !== row.id) problems.push(`deck-pages/${slug}.json is for ${page.slug} (${page.id})`)
    else if (page.fetchedAt !== payload.fetchedAt) problems.push(`deck-pages/${slug}.json is from ${page.fetchedAt}, meta-decks.json from ${payload.fetchedAt}`)
  }
  for (const slug of pages.keys()) if (!rows.has(slug)) problems.push(`deck-pages/${slug}.json is not in the index`)
  return problems
}

/**
 * Replaces the snapshot on disk: every page, the index, the sitemap (deck
 * entries from `index`, card entries from this run's `siteCards`) and
 * meta-decks.json. Page files the index no longer lists are deleted. Call
 * only with a snapshot that passed validateSnapshot().
 *
 * @param {{ out: string, deckPagesDir: string, sitemap: string }} paths
 */
export function writeSnapshot(paths, { payload, index, pages, siteCards }) {
  mkdirSync(paths.deckPagesDir, { recursive: true })
  const keep = new Set(['index.json', ...[...pages.keys()].map((s) => `${s}.json`)])
  for (const [slug, page] of pages) writeFileSync(resolve(paths.deckPagesDir, `${slug}.json`), JSON.stringify(page))
  writeFileSync(resolve(paths.deckPagesDir, 'index.json'), JSON.stringify(index, null, 1) + '\n')
  for (const f of readdirSync(paths.deckPagesDir)) if (f.endsWith('.json') && !keep.has(f)) unlinkSync(resolve(paths.deckPagesDir, f))
  writeFileSync(paths.sitemap, buildSitemap(siteCards, index))
  writeFileSync(paths.out, JSON.stringify(payload))
}
