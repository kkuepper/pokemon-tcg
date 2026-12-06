// Build-time data for the per-archetype deck pages (/meta-decks/<slug>):
// recommended list + variants (scripts/deckVariants.js), a deck code for the
// in-game QR scanner (src/vendor/tcgp-deck-qr), matchups and the cost table
// the tracker section prices missing cards with.
//
// Called by scripts/buildMetaDecks.js with the freshly fetched Limitless
// standings and pairings. Output:
//   public/deck-pages/index.json    one row per page (sitemap, prerender, links)
//   public/deck-pages/<slug>.json   one page's data (~10-30 KB)
// When the fetch fails buildMetaDecks leaves these files as they are.

import { encodePayload } from '../src/vendor/tcgp-deck-qr/payload.js'
import { entityFromImage } from '../src/vendor/tcgp-deck-qr/qr.js'
import {
  buildMatchupTable,
  clusterLists,
  DECK_SIZE,
  deckSlugs,
  diffLists,
  inferEnergy,
  listSize,
  MATCHUP_MIN_GAMES,
  rankVariants,
  VARIANT_MAX_DISTANCE,
  VARIANT_MIN_GAMES,
} from './deckVariants.js'
import { recordPairingMatchups } from './metaDeckStats.js'
import { buildCostTable } from './metaDeckSummary.js'
import { cardToSlug, uniqueCards } from './seoMeta.js'

/** Variants shown on a page: every one with enough games, then the most-played others, up to this many. */
export const VARIANTS_SHOWN = 8

/** Limitless promo set codes → card database set codes. */
const LIMITLESS_SET = { 'P-A': 'PROMO-A', 'P-B': 'PROMO-B', 'P-C': 'PROMO-C' }
const RARITY_ORDER = ['C', 'U', 'R', 'RR', 'AR', 'SR', 'SAR', 'IM', 'S', 'SSR', 'UR']

export function normalizeName(value) {
  return String(value)
    .normalize('NFKC')
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Resolves Limitless decklist rows to card entities (the in-game identity the
 * deck code stores) and to a printing this site has a page and image for.
 * @param dbCards   pokemon-tcg-pocket-database dist/cards.json (every printing, promos included)
 * @param extra     its cards.extra.json (element per printing)
 * @param siteCards public/cards.json
 */
export function buildCardResolver({ dbCards, extra = [], siteCards }) {
  const bySetNum = new Map()
  const byName = new Map()
  for (const rec of dbCards) {
    const entity = entityFromImage(rec.image)
    if (!entity) continue
    bySetNum.set(`${rec.set}-${Number(rec.number)}`, { rec, entity })
    const nk = `${entity.type}:${normalizeName(rec.name)}`
    if (!byName.has(nk)) byName.set(nk, new Map())
    byName.get(nk).set(entity.id, { rec, entity })
  }
  const element = new Map(extra.map((c) => [`${c.set}-${Number(c.number)}`, c.element ?? null]))
  const siteByEntity = new Map()
  const rank = (r) => {
    const i = RARITY_ORDER.indexOf(r)
    return i < 0 ? RARITY_ORDER.length : i
  }
  for (const c of uniqueCards(siteCards)) {
    const entity = entityFromImage(c.image)
    if (!entity) continue
    const k = `${entity.type}:${entity.id}`
    if (!siteByEntity.has(k)) siteByEntity.set(k, [])
    siteByEntity.get(k).push(c)
  }
  for (const list of siteByEntity.values()) {
    list.sort((a, b) => rank(a.rarity) - rank(b.rarity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  /**
   * @param {{ name: string, set?: string, number?: string | number }} row
   * @param {'pokemon' | 'trainer'} category
   */
  function resolve(row, category) {
    const type = category === 'pokemon' ? 'pokemon' : 'trainer'
    const set = LIMITLESS_SET[row.set] ?? row.set
    let hit = row.set != null && row.number != null ? bySetNum.get(`${set}-${parseInt(String(row.number), 10)}`) : null
    if (hit && hit.entity.type !== type) hit = null
    if (!hit) {
      const named = byName.get(`${type}:${normalizeName(row.name)}`)
      if (named && named.size === 1) hit = [...named.values()][0]
    }
    if (!hit) {
      return { key: `name:${category}:${normalizeName(row.name)}`, name: row.name, category, entityId: null, element: null, site: [] }
    }
    const site = siteByEntity.get(`${type}:${hit.entity.id}`) ?? []
    return {
      key: `${type === 'pokemon' ? 'pk' : 'tr'}:${hit.entity.id}`,
      name: row.name,
      category,
      entityId: hit.entity.id,
      element: type === 'pokemon' ? element.get(`${hit.rec.set}-${Number(hit.rec.number)}`) ?? null : null,
      site,
    }
  }
  return { resolve }
}

/** Decklist → card copies (rows of the same card summed) plus the card info seen. */
export function decklistCounts(decklist, resolver, info) {
  const counts = new Map()
  for (const category of ['pokemon', 'trainer']) {
    for (const row of decklist?.[category] ?? []) {
      if (!row?.name) continue
      const card = resolver.resolve(row, category)
      if (!info.has(card.key)) info.set(card.key, card)
      counts.set(card.key, (counts.get(card.key) ?? 0) + (Number(row.count) || 1))
    }
  }
  return counts
}

/** Sorted list rows: Pokémon first, then Trainers; more copies first, then name. */
function sortedList(counts, info) {
  return [...counts.entries()].sort(([a, na], [b, nb]) => {
    const ca = info.get(a)?.category === 'pokemon' ? 0 : 1
    const cb = info.get(b)?.category === 'pokemon' ? 0 : 1
    if (ca !== cb) return ca - cb
    if (na !== nb) return nb - na
    const x = info.get(a)?.name ?? a
    const y = info.get(b)?.name ?? b
    return x < y ? -1 : x > y ? 1 : 0
  })
}

/**
 * Deck code for a list, or why there is none.
 * @returns {{ qr: string | null, energy: number[] | null, qrIssue?: 'cards' | 'energy', qrMissing?: string[] }}
 */
export function variantDeckCode(counts, info, dragonEnergy = {}) {
  const rows = sortedList(counts, info).map(([k, n]) => ({ ...info.get(k), count: n }))
  const missing = rows.filter((r) => r.entityId == null).map((r) => r.name)
  const pokemon = rows.filter((r) => r.category === 'pokemon')
  const energy = inferEnergy(pokemon, dragonEnergy)
  if (missing.length) return { qr: null, energy, qrIssue: 'cards', qrMissing: missing }
  if (!energy) return { qr: null, energy: null, qrIssue: 'energy' }
  const repeat = (list) => list.flatMap((r) => Array(r.count).fill(r.entityId))
  try {
    const qr = encodePayload({
      trainerIds: repeat(rows.filter((r) => r.category === 'trainer')),
      pokemonIds: repeat(pokemon),
      energyTypes: energy,
    })
    return { qr, energy }
  } catch (err) {
    return { qr: null, energy, qrIssue: 'cards', qrMissing: [err instanceof Error ? err.message : String(err)] }
  }
}

/** dragonEnergy.json (keyed by card id) → entity id → Energy values. */
export function dragonEnergyByEntity(data, resolver) {
  const out = {}
  const values = { Grass: 1, Fire: 2, Water: 3, Lightning: 4, Psychic: 5, Fighting: 6, Darkness: 7, Metal: 8 }
  for (const [id, entry] of Object.entries(data?.cards ?? {})) {
    const [set, num] = [id.slice(0, id.lastIndexOf('-')), id.slice(id.lastIndexOf('-') + 1)]
    const card = resolver.resolve({ name: entry.name, set, number: num }, 'pokemon')
    if (card.entityId == null) continue
    out[String(card.entityId)] = entry.energy.map((e) => values[e]).filter(Boolean)
  }
  return out
}

function cardEntry(card) {
  const site = card.site[0]
  const out = { name: card.name, category: card.category }
  if (site) {
    const [set, num] = site.id.split('-')
    out.id = site.id
    out.path = `/${cardToSlug(site)}`
    out.img = `${set}/${parseInt(num, 10)}`
  }
  if (card.entityId == null) out.unknown = true
  return out
}

/**
 * @param standings  every standings row of the window (with decklists; one row per registered deck in multi-deck events)
 * @param pairings   every pairing, with _deck1/_deck2 (multiDeck.tournamentResults; one per game in multi-deck events)
 * @param payload    the aggregated meta-decks.json (deck order, highlight cards, sample gate)
 * @returns {{ index: object, pages: Map<string, object>, slugs: Map<string, string> }}
 */
export function buildDeckPages({ standings, pairings, payload, resolver, siteCards, fingerprints = null, dragonEnergy = {} }) {
  const pageDecks = (payload.decks ?? []).filter((d) => d.meetsSampleGate)
  const slugs = deckSlugs(pageDecks)
  const opponents = pageDecks.map((d) => ({ id: d.id, name: d.name, slug: slugs.get(d.id) }))

  const matrix = new Map()
  let matches = 0
  let bothKnown = 0
  let mirrors = 0
  for (const p of pairings) {
    if (!p.player1 || !p.player2 || p.winner === -1 || p.winner == null) continue
    matches += 1
    if (p._deck1 && p._deck2) {
      bothKnown += 1
      if (p._deck1 === p._deck2) mirrors += 1
    }
    recordPairingMatchups(matrix, p)
  }

  const entriesByDeck = new Map()
  const infoByDeck = new Map()
  let decklists = 0
  let fullLists = 0
  for (const row of standings) {
    if (!row.decklist || !row.deck?.id) continue
    decklists += 1
    if (!slugs.has(row.deck.id)) continue
    const info = infoByDeck.get(row.deck.id) ?? new Map()
    infoByDeck.set(row.deck.id, info)
    const cards = decklistCounts(row.decklist, resolver, info)
    if (listSize(cards) !== DECK_SIZE) continue
    fullLists += 1
    const { wins = 0, losses = 0, ties = 0 } = row.record ?? {}
    if (!entriesByDeck.has(row.deck.id)) entriesByDeck.set(row.deck.id, [])
    entriesByDeck.get(row.deck.id).push({ cards, wins, losses, ties })
  }

  const header = {
    fetchedAt: payload.fetchedAt,
    sampleWindowStart: payload.sampleWindowStart,
    sampleWindowDays: payload.sampleWindowDays,
    tournamentCount: payload.tournamentCount,
    source: payload.source,
  }
  const pages = new Map()
  const index = []
  let totalVariants = 0
  for (const deck of pageDecks) {
    const slug = slugs.get(deck.id)
    const info = infoByDeck.get(deck.id) ?? new Map()
    const ranked = rankVariants(clusterLists(entriesByDeck.get(deck.id) ?? []))
    totalVariants += ranked.length
    if (ranked.length === 0) continue
    const shown = [
      ...ranked.filter((v) => v.enoughData),
      ...ranked.filter((v) => !v.enoughData && v.lists >= 2),
    ].slice(0, VARIANTS_SHOWN)
    if (shown.length === 0) shown.push(ranked[0])
    const best = shown[0]
    const used = new Set()
    const variants = shown.map((v, i) => {
      for (const k of v.cards.keys()) used.add(k)
      const code = variantDeckCode(v.cards, info, dragonEnergy)
      const out = {
        lists: v.lists,
        wins: v.wins,
        losses: v.losses,
        ties: v.ties,
        games: v.games,
        winRate: v.winRate,
        wilson: Number(v.wilson.toFixed(4)),
        enoughData: v.enoughData,
        list: sortedList(v.cards, info),
        ...code,
      }
      if (i > 0) {
        const d = diffLists(best.cards, v.cards)
        out.diff = { added: d.added, removed: d.removed }
        for (const [k] of d.removed) used.add(k)
      }
      return out
    })
    const cards = {}
    for (const k of [...used].sort()) if (info.has(k)) cards[k] = cardEntry(info.get(k))
    const hidden = ranked.filter((v) => !shown.includes(v))

    // Tracker section: price the recommended list, every printing of each card counting.
    const rows = sortedList(best.cards, info).map(([k, n]) => {
      const c = info.get(k)
      return { name: c?.name ?? k, category: c?.category ?? 'trainer', copies: n, cardIds: (c?.site ?? []).map((s) => s.id) }
    })
    const { table, lists } = buildCostTable([rows], siteCards, fingerprints)

    const matchups = buildMatchupTable(matrix.get(deck.id), opponents.filter((o) => o.id !== deck.id))
    const page = {
      ...header,
      slug,
      id: deck.id,
      name: deck.name,
      wins: deck.wins,
      losses: deck.losses,
      ties: deck.ties,
      games: deck.games,
      deckEntries: deck.deckEntries,
      playShare: deck.playShare,
      ...(deck.strength != null
        ? { strength: deck.strength, strengthLow: deck.strengthLow, strengthHigh: deck.strengthHigh, strengthRank: deck.strengthRank, strengthRanked: payload.strengthRanked }
        : {}),
      highlightCards: (deck.highlightCards ?? []).slice(0, 3).map((c) => {
        const site = c.cardId ? siteCards.find((s) => s.id === c.cardId) : null
        return {
          name: c.name,
          ...(c.imageSet != null && c.imageNum != null ? { img: `${c.imageSet}/${c.imageNum}` } : {}),
          ...(site ? { path: `/${cardToSlug(site)}` } : {}),
        }
      }),
      clusteredLists: (entriesByDeck.get(deck.id) ?? []).length,
      variantCount: ranked.length,
      variantMinGames: VARIANT_MIN_GAMES,
      variantMaxDistance: VARIANT_MAX_DISTANCE,
      matchupMinGames: MATCHUP_MIN_GAMES,
      cards,
      variants,
      hiddenVariants: { count: hidden.length, lists: hidden.reduce((n, v) => n + v.lists, 0) },
      matchups,
      costTable: table,
      buildList: lists[0],
    }
    pages.set(slug, page)
    index.push({
      slug,
      id: deck.id,
      name: deck.name,
      games: deck.games,
      wins: deck.wins,
      losses: deck.losses,
      ties: deck.ties,
      deckEntries: deck.deckEntries,
      best: { games: best.games, wins: best.wins, losses: best.losses, ties: best.ties, winRate: best.winRate, wilson: Number(best.wilson.toFixed(4)), enoughData: best.enoughData, qr: !!variants[0].qr },
    })
  }

  return {
    slugs: new Map(index.map((d) => [d.id, d.slug])),
    pages,
    index: {
      ...header,
      stats: {
        decklists,
        clusteredLists: fullLists,
        matches,
        matchesBothDecksKnown: bothKnown,
        mirrorMatches: mirrors,
        archetypes: index.length,
        variants: totalVariants,
        labelSource: 'Limitless standings deck labels (deck.id / deck.name)',
      },
      decks: index,
    },
  }
}
