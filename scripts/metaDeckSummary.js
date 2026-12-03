// Meta decks list data: the part of public/meta-decks.json the collapsed deck
// list shows, plus links from each deck's key cards to their odds pages.
// The full file (≈450 KB: every card in every list, matchups) is only needed
// when a deck is expanded. This summary is what the prerender renders and
// inlines into /meta-decks, and what the page fetches on client navigation.
//
//   node scripts/metaDeckSummary.js   public/meta-decks.json + public/cards.json
//                                     → public/meta-decks-summary.json

import { existsSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { cardToSlug, uniqueCards } from './seoMeta.js'

const HEADER_FIELDS = [
  'game', 'fetchedAt', 'tournamentCount', 'sampleWindowDays', 'sampleWindowStart', 'rankMinGames',
  'rankMinEntries', 'totalDeckEntries', 'totalMatches', 'refreshFailedAt', 'source', 'error',
]
const DECK_FIELDS = [
  'id', 'name', 'playShare', 'winRate', 'games', 'deckEntries', 'consistencyScore', 'brickRiskScore',
  'consistencySample', 'meetsSampleGate',
]

/** A card is in a deck's core list when at least this share of lists runs it. */
export const CORE_LIST_RATE = 0.5
/** Deck size in Pokémon TCG Pocket. */
export const DECK_SIZE = 20
/** Copies assumed for a key card when the data has no count (meta-decks.json from before key-card counts). */
export const DEFAULT_KEY_CARD_COPIES = 2

/** Same rule as normName in src/utils/deckCost.ts: case and straight vs curly apostrophes. */
export function normName(name) {
  return name.toLowerCase().replace(/[’‘`]/g, "'").trim()
}

/**
 * Lookup for the cost table: printings by id and by name, pack labels.
 * cards.json lists a card once per booster it's in, with that booster's rate.
 */
function costIndex(cards) {
  const byId = new Map()
  const byName = new Map()
  const packsPerSet = new Map()
  for (const c of cards) {
    if (!byId.has(c.id)) byId.set(c.id, [])
    byId.get(c.id).push(c)
    const n = normName(c.name)
    if (!byName.has(n)) byName.set(n, new Set())
    byName.get(n).add(c.id)
    if (!c.obtainable && c.perPackRate > 0) {
      if (!packsPerSet.has(c.set)) packsPerSet.set(c.set, new Set())
      packsPerSet.get(c.set).add(c.pack ?? '')
    }
  }
  const packLabel = (c) => {
    const multi = (packsPerSet.get(c.set)?.size ?? 0) > 1
    const pack = (c.pack ?? '').startsWith(`${c.setName} `) ? c.pack.slice(c.setName.length + 1) : (c.pack ?? '')
    return multi && pack ? `${c.setName} — ${pack}` : c.setName
  }
  /** [packKey, rate] for one card id, best first. */
  const packsOf = (id) =>
    (byId.get(id) ?? [])
      .filter(c => !c.obtainable && c.perPackRate > 0)
      .map(c => [`${c.set}|${c.pack ?? ''}`, c.perPackRate, packLabel(c)])
      .sort((a, b) => b[1] - a[1])
  const bestRate = (id) => packsOf(id)[0]?.[1] ?? 0
  return { byId, byName, packsOf, bestRate }
}

/**
 * The deck's core list: every card (printings merged by name) in at least
 * half the lists, at its rounded average copy count (1-2), most-played first,
 * up to 20 cards. Returns rows { name, category, copies, cardIds }.
 */
export function coreList(deck) {
  const merged = new Map()
  const rows = [
    ...(deck.highlightCards ?? []).map(c => ({
      ...c,
      category: 'pokemon',
      listRate: c.listRate ?? 1,
      avgCount: c.avgCount ?? DEFAULT_KEY_CARD_COPIES,
    })),
    ...(deck.otherCards ?? []),
  ]
  for (const row of rows) {
    const key = `${row.category}:${normName(row.name)}`
    let m = merged.get(key)
    if (!m) {
      m = { name: row.name, category: row.category, listRate: 0, copyWeight: 0, cardIds: [] }
      merged.set(key, m)
    }
    m.listRate += row.listRate
    m.copyWeight += row.listRate * row.avgCount
    if (row.cardId) m.cardIds.push([row.cardId, row.listRate])
  }
  const core = [...merged.values()]
    .map(m => ({
      name: m.name,
      category: m.category,
      listRate: Math.min(1, m.listRate),
      copies: Math.min(2, Math.max(1, Math.round(m.copyWeight / m.listRate))),
      // Most-played printing first.
      cardIds: m.cardIds.sort((a, b) => b[1] - a[1]).map(([id]) => id),
    }))
    .filter(m => m.listRate >= CORE_LIST_RATE)
    .sort((a, b) => b.listRate - a.listRate || b.copies - a.copies)
  const out = []
  let size = 0
  for (const row of core) {
    if (size + row.copies > DECK_SIZE) continue
    out.push(row)
    size += row.copies
  }
  return out
}

/**
 * Which printing a core-list row is priced as. Pokémon: the best-rate
 * printing among those the lists use (another printing of the same name that
 * nobody lists can be a different card); unresolved names fall back to the
 * best-rate printing of that name. Trainers: the best-rate printing of that
 * name (every printing of a Trainer is the same card).
 */
function pickPrinting(row, index) {
  const sameName = [...(index.byName.get(normName(row.name)) ?? [])]
  if (row.category === 'pokemon' && row.cardIds.length) {
    // Plus same-set reprints (foil / alt-art copies with the same stats).
    const fp = index.fingerprints
    const twins = fp
      ? sameName.filter(other => row.cardIds.some(id =>
          id.split('-')[0] === other.split('-')[0] && fp.has(id) && fp.get(id) === fp.get(other)))
      : []
    const ids = [...new Set([...row.cardIds, ...twins])]
    const id = [...ids].sort((a, b) => index.bestRate(b) - index.bestRate(a))[0]
    return { id, ids }
  }
  const pool = [...new Set([...row.cardIds, ...sameName])]
  if (pool.length === 0) return { id: null, ids: [] }
  const id = [...pool].sort((a, b) => index.bestRate(b) - index.bestRate(a))[0]
  return { id, ids: row.category === 'trainer' ? pool : [id] }
}

/**
 * Per-deck build lists plus one shared table of the cards and boosters they
 * use (src/utils/deckCost.ts prices them in the app and at build time).
 */
export function buildCostData(decks, cards, fingerprints = null) {
  const index = { ...costIndex(cards), fingerprints }
  const table = { cards: {}, packs: {} }
  const lists = decks.map(deck =>
    coreList(deck).map(row => {
      const { id, ids } = pickPrinting(row, index)
      const key = id ?? `name:${row.name}`
      if (!table.cards[key]) {
        const db = id ? index.byId.get(id)?.[0] : null
        const packs = id ? index.packsOf(id) : []
        for (const [packKey, , label] of packs) table.packs[packKey] = label
        table.cards[key] = {
          name: row.category === 'trainer' || !db ? row.name : db.name,
          category: row.category,
          rarity: db?.rarity ?? null,
          ids,
          packs: packs.map(([packKey, rate]) => [packKey, Number(rate.toPrecision(6))]),
        }
      }
      return [key, row.copies]
    }),
  )
  return { table, lists }
}

/**
 * Card id → stats fingerprint (type, element, stage, HP, retreat, weakness)
 * from the card database package's cards.extra.json.
 */
export function cardFingerprints(extra) {
  const map = new Map()
  for (const c of extra) {
    const id = `${c.set}-${String(c.number).padStart(3, '0')}`
    map.set(id, [c.type, c.element, c.stage, c.health, c.retreatCost, c.weakness].join('|'))
  }
  return map
}

/** cards.extra.json of the installed card database, or null if it can't be read. */
export function loadFingerprints(root) {
  try {
    const path = resolve(root, 'node_modules/pokemon-tcg-pocket-database/dist/cards.extra.json')
    return cardFingerprints(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    return null
  }
}

/**
 * @param payload      meta-decks.json
 * @param cards        cards.json (card pages exist for these ids)
 * @param fingerprints cardFingerprints() for same-set reprints; optional
 */
export function buildMetaDeckSummary(payload, cards, fingerprints = null) {
  const byId = new Map(uniqueCards(cards).map(c => [c.id, c]))
  const { table, lists } = buildCostData(payload.decks ?? [], cards, fingerprints)
  const out = {}
  for (const key of HEADER_FIELDS) if (payload[key] !== undefined) out[key] = payload[key]
  out.decks = (payload.decks ?? []).map((deck, i) => {
    const d = {}
    for (const key of DECK_FIELDS) if (deck[key] !== undefined) d[key] = deck[key]
    d.highlightCards = (deck.highlightCards ?? []).slice(0, 3).map(card => {
      const known = card.cardId ? byId.get(card.cardId) : null
      return {
        name: card.name,
        ...(card.imageSet != null && card.imageNum != null ? { imageSet: card.imageSet, imageNum: card.imageNum } : {}),
        ...(known ? { path: `/${cardToSlug(known)}` } : {}),
      }
    })
    d.buildList = lists[i]
    return d
  })
  out.costTable = table
  return out
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const metaPath = resolve(root, 'public/meta-decks.json')
  if (!existsSync(metaPath)) {
    console.warn('⚠ public/meta-decks.json missing — meta decks summary not written')
    return
  }
  const payload = JSON.parse(readFileSync(metaPath, 'utf8'))
  const cards = JSON.parse(readFileSync(resolve(root, 'public/cards.json'), 'utf8'))
  const summary = buildMetaDeckSummary(payload, cards, loadFingerprints(root))
  writeFileSync(resolve(root, 'public/meta-decks-summary.json'), JSON.stringify(summary))
  const linked = summary.decks.reduce((n, d) => n + d.highlightCards.filter(c => c.path).length, 0)
  console.log(`✓ Summarized ${summary.decks.length} meta decks (${linked} key-card links) → public/meta-decks-summary.json`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isDirectRun) main()
