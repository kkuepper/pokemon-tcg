// Shared SEO data for the build scripts (sitemap in buildCardDb.js, static
// pages in prerender.js). Page titles and descriptions live in one place,
// src/siteMeta.json, which src/utils/pageMeta.ts reads too. index.html carries
// a copy of the home tags for the dev server; scripts/prerender.test.js checks
// that it still matches.

import { existsSync, readFileSync } from 'fs'

const SITE_META = JSON.parse(readFileSync(new URL('../src/siteMeta.json', import.meta.url), 'utf8'))

export const SITE_URL = 'https://kkuepper.github.io/pokemon-tcg'

/** Same rule as src/utils/slug.ts. */
export function cardToSlug(card) {
  const name = card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `${name}-${card.id.toLowerCase()}`
}

/** Absolute URL for an app path ('/' or '/meta-decks'). No trailing slash except the root. */
export function pageUrl(path) {
  return path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`
}

export const HOME_META = SITE_META.home

/** Routes with their own view in src/router.ts (not the home/card route). */
export const STATIC_PAGES = [SITE_META.metaDecks, SITE_META.tracker, SITE_META.stepUpMissions, SITE_META.limitedBattles, SITE_META.privacy]

function formatPct(rate) {
  const pct = rate * 100
  const str = pct >= 1 ? pct.toFixed(2) : pct.toFixed(4)
  return str.replace(/\.?0+$/, '') + '%'
}

/** Same labels as RARITY_LABELS in src/types/card.ts (checked by scripts/prerender.test.js). */
export const RARITY_LABELS = {
  C: 'Common',
  U: 'Uncommon',
  R: 'Rare',
  RR: 'Double Rare',
  AR: 'Art Rare',
  SR: 'Super Rare',
  SAR: 'Special Art Rare',
  IM: 'Immersive',
  UR: 'Crown Rare',
  S: 'Shiny',
  SSR: 'Shiny Super Rare',
}

/** Public URL of the card thumbnail: A1-036 → …/images/cards/A1/36.webp (same files as TrackerView). */
export function cardImageUrl(card) {
  const [set, paddedNum] = card.id.split('-')
  return `${SITE_URL}/images/cards/${set}/${parseInt(paddedNum, 10)}.webp`
}

export function cardMeta(card) {
  const mission = card.obtainable === 'mission'
  const label = `${card.id}, ${RARITY_LABELS[card.rarity] ?? card.rarity}`
  return {
    path: `/${cardToSlug(card)}`,
    title: mission ? `${card.name} (${card.id}) — Mission reward` : `${card.name} (${card.id}) — Pack Odds`,
    description: mission
      ? `${card.name} (${label}) is a mission reward in ${card.setName}, not pulled from a booster pack.`
      : `Pull rate for ${card.name} (${label}) from ${card.setName}: ${formatPct(card.perPackRate)} per pack. Find pack odds for every card in Pokémon TCG Pocket.`,
    image: cardImageUrl(card),
  }
}

/**
 * cards.json lists a card once per pack it appears in. Keep the first entry
 * per id — the same one App.vue resolves from a slug.
 */
export function uniqueCards(cards) {
  const seen = new Set()
  return cards.filter((card) => {
    if (seen.has(card.id)) return false
    seen.add(card.id)
    return true
  })
}

/** Sitemap priority per static view; the tracker, meta-decks and step-up missions pages are search landing pages. */
const STATIC_PRIORITY = { '/tracker': '0.8', '/meta-decks': '0.8', '/step-up-missions': '0.8', '/limited-battles': '0.8' }

/** App path of an archetype page. */
export function deckPagePath(slug) {
  return `/meta-decks/${slug}`
}

/**
 * public/deck-pages/index.json (scripts/deckPages.js), or an empty index when
 * the deck pages haven't been built yet.
 */
export function readDeckIndex(path = new URL('../public/deck-pages/index.json', import.meta.url)) {
  try {
    if (!existsSync(path)) return { decks: [] }
    const index = JSON.parse(readFileSync(path, 'utf8'))
    return Array.isArray(index?.decks) ? index : { decks: [] }
  } catch {
    return { decks: [] }
  }
}

/**
 * public/sitemap.xml: home, the static views, one URL per archetype page
 * (deckIndex.decks), then one URL per unique card id.
 */
export function buildSitemap(cards, deckIndex = { decks: [] }) {
  const entries = [
    { loc: pageUrl(HOME_META.path), changefreq: 'weekly', priority: '1.0' },
    ...STATIC_PAGES.map(page => ({ loc: pageUrl(page.path), changefreq: 'weekly', priority: STATIC_PRIORITY[page.path] ?? '0.3' })),
    ...(deckIndex.decks ?? []).map(d => ({ loc: pageUrl(deckPagePath(d.slug)), changefreq: 'weekly', priority: '0.7' })),
    ...uniqueCards(cards).map(card => ({ loc: pageUrl(`/${cardToSlug(card)}`), changefreq: 'monthly', priority: '0.8' })),
  ].map(({ loc, changefreq, priority }) =>
    `  <url>\n    <loc>${loc}</loc>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`
  ).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`
}
