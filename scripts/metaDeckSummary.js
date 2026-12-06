// Meta decks list data: the part of public/meta-decks.json the deck list
// shows, plus links from each deck's key cards to their odds pages.
// The page never loads the full file (≈450 KB: every card in every list,
// matchups); a deck's details are on its own page (public/deck-pages/). This
// summary is what the prerender renders and inlines into /meta-decks, and
// what the page fetches on client navigation.
//
//   node scripts/metaDeckSummary.js   public/meta-decks.json + public/cards.json
//                                     → public/meta-decks-summary.json

import { existsSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { cardToSlug, uniqueCards } from './seoMeta.js'

const HEADER_FIELDS = [
  'game', 'fetchedAt', 'tournamentCount', 'sampleWindowDays', 'sampleWindowStart', 'rankMinGames',
  'rankMinEntries', 'totalDeckEntries', 'totalMatches', 'strengthInterval', 'strengthRuns', 'strengthRanked', 'strengthHistory', 'refreshFailedAt', 'source', 'error',
]
const DECK_FIELDS = [
  'id', 'slug', 'name', 'playShare', 'winRate', 'games', 'deckEntries', 'consistencyScore', 'brickRiskScore',
  'consistencySample', 'meetsSampleGate', 'strength', 'strengthLow', 'strengthHigh', 'strengthRank',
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
    if (inBooster(c)) {
      if (!packsPerSet.has(c.set)) packsPerSet.set(c.set, new Set())
      packsPerSet.get(c.set).add(c.pack ?? '')
    }
  }
  const packLabel = (c) => {
    const multi = (packsPerSet.get(c.set)?.size ?? 0) > 1
    const pack = (c.pack ?? '').startsWith(`${c.setName} `) ? c.pack.slice(c.setName.length + 1) : (c.pack ?? '')
    return multi && pack ? `${c.setName} — ${pack}` : c.setName
  }
  /** Best single-booster rate of one card id (for picking a key printing). */
  const bestRate = (id) => Math.max(0, ...(byId.get(id) ?? []).filter(inBooster).map(c => c.perPackRate))
  return { byId, byName, packLabel, bestRate }
}

/** In a booster: has a pull rate and isn't a mission-only printing. Only these can be pulled or bought with points. */
function inBooster(c) {
  return !c.obtainable && c.perPackRate > 0
}

/**
 * One option per expansion for a set of printings: the printings in that
 * expansion's boosters, P(at least one in a pack) = 1 − ∏(1 − pᵢ) per booster,
 * and their rarities (points buy the cheapest).
 */
function optionsFor(ids, index, table) {
  const bySet = new Map()
  for (const id of ids) {
    for (const c of index.byId.get(id) ?? []) {
      if (!inBooster(c)) continue
      if (!bySet.has(c.set)) bySet.set(c.set, { rarities: new Set(), miss: new Map() })
      const o = bySet.get(c.set)
      o.rarities.add(c.rarity)
      const packKey = `${c.set}|${c.pack ?? ''}`
      o.miss.set(packKey, (o.miss.get(packKey) ?? 1) * (1 - c.perPackRate))
      table.packs[packKey] = index.packLabel(c)
      if (!table.sets[c.set]) table.sets[c.set] = { name: c.setName }
      if (c.ratesEstimated) table.sets[c.set].estimated = true
    }
  }
  return [...bySet.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([set, o]) => ({
      set,
      rarities: [...o.rarities].sort(),
      packs: [...o.miss.entries()]
        .map(([packKey, miss]) => [packKey, Number((1 - miss).toPrecision(6))])
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
    }))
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
 * The printings that count as a core-list row. Pokémon: the printings the
 * lists use, plus same-set reprints with identical stats (foil / alt-art);
 * a name nobody resolved falls back to the best-rate printing of that name.
 * Trainers: every printing of that name (all the same card). `id` is the key
 * printing: the most-played listed one, else the best-rate one.
 */
function printingsOf(row, index) {
  const sameName = [...(index.byName.get(normName(row.name)) ?? [])].sort()
  if (row.category === 'pokemon' && row.cardIds.length) {
    const fp = index.fingerprints
    const twins = fp
      ? sameName.filter(other => row.cardIds.some(id =>
          id.split('-')[0] === other.split('-')[0] && fp.has(id) && fp.get(id) === fp.get(other)))
      : []
    return { id: row.cardIds[0], ids: [...new Set([...row.cardIds, ...twins])] }
  }
  const pool = [...new Set([...row.cardIds, ...sameName])]
  if (pool.length === 0) return { id: null, ids: [] }
  const id = row.cardIds[0] ?? [...pool].sort((a, b) => index.bestRate(b) - index.bestRate(a))[0]
  return { id, ids: row.category === 'trainer' ? pool : [id] }
}

/**
 * Per-deck build lists plus one shared table of the cards, boosters and
 * expansions they use (src/utils/deckCost.ts prices them).
 */
export function buildCostData(decks, cards, fingerprints = null) {
  return buildCostTable(decks.map(coreList), cards, fingerprints)
}

/**
 * Cost table and build lists for any lists of rows { name, category,
 * copies, cardIds } (coreList's shape; deck pages pass their recommended
 * list, cardIds = every printing of that card).
 */
export function buildCostTable(rowLists, cards, fingerprints = null) {
  const index = { ...costIndex(cards), fingerprints }
  const table = { cards: {}, packs: {}, sets: {} }
  const lists = rowLists.map(rows =>
    rows.map(row => {
      const { id, ids } = printingsOf(row, index)
      const base = id ?? `name:${row.name}`
      // The same key printing with other printings (another deck lists more) gets its own entry.
      let key = base
      for (let i = 2; table.cards[key] && table.cards[key].ids.join() !== ids.join(); i++) key = `${base}#${i}`
      if (!table.cards[key]) {
        const db = id ? index.byId.get(id)?.[0] : null
        table.cards[key] = {
          name: row.category === 'trainer' || !db ? row.name : db.name,
          category: row.category,
          ids,
          options: optionsFor(ids, index, table),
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
 * @param costs        { precompute, now }: precomputeCosts from
 *                     src/utils/metaDecksMeta.ts and the instant deciding which
 *                     free cards are live; adds costsAt + costCache. Optional.
 */
export function buildMetaDeckSummary(payload, cards, fingerprints = null, costs = null) {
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
  if (costs) {
    out.costsAt = costs.now.toISOString()
    out.costCache = costs.precompute(out, costs.now)
  }
  return out
}

/**
 * src/utils/metaDecksMeta.ts through Vite (TypeScript, JSON imports), for
 * precomputeCosts. Same approach as scripts/prerender.js loadRenderer.
 */
export async function loadCostModule(root) {
  const { createServer } = await import('vite')
  const server = await createServer({
    root,
    logLevel: 'error',
    appType: 'custom',
    // SSR load only: no browser dependency pre-bundling (its scan would race the close).
    optimizeDeps: { noDiscovery: true, entries: [] },
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  try {
    const mod = await server.ssrLoadModule('/src/utils/metaDecksMeta.ts')
    return { precompute: mod.precomputeCosts }
  } finally {
    await server.close()
  }
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const metaPath = resolve(root, 'public/meta-decks.json')
  if (!existsSync(metaPath)) {
    console.warn('⚠ public/meta-decks.json missing — meta decks summary not written')
    return
  }
  const payload = JSON.parse(readFileSync(metaPath, 'utf8'))
  const cards = JSON.parse(readFileSync(resolve(root, 'public/cards.json'), 'utf8'))
  const started = Date.now()
  const { precompute } = await loadCostModule(root)
  // Built before Vite stamps __BUILD_TIME__; the page re-simulates any deck
  // whose live free cards differ at its own "now" (same seeds, same numbers).
  const summary = buildMetaDeckSummary(payload, cards, loadFingerprints(root), { precompute, now: new Date() })
  writeFileSync(resolve(root, 'public/meta-decks-summary.json'), JSON.stringify(summary))
  const linked = summary.decks.reduce((n, d) => n + d.highlightCards.filter(c => c.path).length, 0)
  console.log(`✓ Summarized ${summary.decks.length} meta decks (${linked} key-card links, ${Object.keys(summary.costCache).length} simulated costs in ${((Date.now() - started) / 1000).toFixed(1)}s) → public/meta-decks-summary.json`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isDirectRun) {
  main().catch(err => {
    console.error(err)
    process.exit(1)
  })
}
