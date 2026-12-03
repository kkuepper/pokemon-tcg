// What a meta deck really costs a free-to-play player: copies the deck runs,
// minus copies you can get without packs (src/data/freeCards.json), priced
// with the same per-pack rates and pack point costs as the rest of the site.
//
// "Packs" = the fewest packs (split over the boosters the cards come from) for
// a 50% chance to own every copy still needed, i.e. the median, the same
// target and independence assumption CompleteTheSet uses (packsToComplete),
// extended to copy counts. "Pack points" = buying every needed copy with pack
// points instead (PACK_POINT_COST), the in-game alternative.
//
// Everything here is pure; "now" is always passed in, so the build (build
// date) and the browser (today) can each decide what's live, and tests can
// pin it.
import type { CardRarity } from '../types/card'
import { packsAcrossBoosters } from './odds'
import { PACK_POINT_COST } from './packPoints'

export type FreeSourceType = 'elite_gift' | 'mission' | 'shop' | 'promo_pack' | 'rental'

export interface FreeCardEntry {
  /** Card id as the source prints it, in the card DB's format (A3-144; P-A-005 for Promo-A, which the DB doesn't have). */
  id: string
  name: string
  /** Copies granted; null = bought per copy (shop), so it covers every copy a deck runs. */
  quantity: number | null
  sourceType: FreeSourceType
  /** Short label, e.g. "Solo battle missions". */
  source: string
  event?: string
  /** ISO datetimes; start inclusive, end exclusive; null = no limit. */
  start: string | null
  end: string | null
  url: string
}

export interface RentalEntry {
  deck: string
  set: string
  setName: string
  highlightCardIds: string[]
  highlightNames: string[]
  start: string | null
  end: string | null
  url: string
}

export interface FreeCardsData {
  checked: string
  freeCards: FreeCardEntry[]
  rentals: RentalEntry[]
}

/** One card in the cost table of meta-decks-summary.json (scripts/metaDeckSummary.js). */
export interface CostCard {
  name: string
  category: 'pokemon' | 'trainer'
  /** null when the card isn't in the card DB (no rate, no pack point price). */
  rarity: CardRarity | null
  /** Card ids that count as this card (printings) for the tracker. */
  ids: string[]
  /** [packKey, perPackRate], best rate first; empty when not in any booster. */
  packs: [string, number][]
}

export interface CostTable {
  cards: Record<string, CostCard>
  /** packKey → label ("Dual Fusion — Pikachu"). */
  packs: Record<string, string>
}

/** [cardKey, copies] */
export type BuildListEntry = [string, number]

export const COST_TARGET = 0.5

/** Inside [start, end). */
export function isLive(entry: { start: string | null; end: string | null }, now: Date): boolean {
  const t = now.getTime()
  if (entry.start && t < Date.parse(entry.start)) return false
  if (entry.end && t >= Date.parse(entry.end)) return false
  return true
}

export function liveFreeCards(entries: readonly FreeCardEntry[], now: Date): FreeCardEntry[] {
  return entries.filter(e => e.sourceType !== 'rental' && e.sourceType !== 'promo_pack' && isLive(e, now))
}

export function liveRentals(rentals: readonly RentalEntry[], now: Date): RentalEntry[] {
  return rentals.filter(r => isLive(r, now))
}

/** Card names compared loosely: case and straight vs curly apostrophes (Limitless vs the card DB). */
export function normName(name: string): string {
  return name.toLowerCase().replace(/[’‘`]/g, "'").trim()
}

/**
 * Free entries that give copies of this card: same id, or for Trainers the
 * same name (every printing of a Trainer is the same card in deck building).
 */
export function freeEntriesFor(card: CostCard, free: readonly FreeCardEntry[]): FreeCardEntry[] {
  const ids = new Set(card.ids)
  const name = normName(card.name)
  return free.filter(e => ids.has(e.id) || (card.category === 'trainer' && normName(e.name) === name))
}

export interface DeckCostRow {
  key: string
  name: string
  copies: number
  /** Copies covered by live free entries. */
  free: number
  /** Copies still to get (after free cards, and after owned cards when a collection was given). */
  need: number
  freeSources: FreeCardEntry[]
}

export interface DeckCost {
  /** Packs for a 50% chance to get every needed copy (Infinity if impossible). */
  packs: number
  /** Pack points to buy every needed copy outright. */
  points: number
  rows: DeckCostRow[]
  freeCopies: number
  totalCopies: number
  /** Where most of the packs go; null when nothing is left to pull. */
  bestPack: { key: string; label: string; packs: number } | null
  /** Needed cards no booster has (promo / event cards); not in packs or points. */
  notInPacks: DeckCostRow[]
}

export interface DeckCostOptions {
  /** Live free entries; [] for the raw cost. */
  free?: readonly FreeCardEntry[]
  /** Tracked card ids; the tracker stores "have it", so an owned card counts as one copy. */
  owned?: ReadonlySet<string> | null
  target?: number
}

export function deckCost(list: readonly BuildListEntry[], table: CostTable, opts: DeckCostOptions = {}): DeckCost {
  const free = opts.free ?? []
  const owned = opts.owned ?? null
  const target = opts.target ?? COST_TARGET
  const rows: DeckCostRow[] = []
  for (const [key, copies] of list) {
    const card = table.cards[key]
    if (!card) continue
    const sources = freeEntriesFor(card, free)
    const unlimited = sources.some(s => s.quantity == null)
    const granted = unlimited ? copies : sources.reduce((s, e) => s + (e.quantity ?? 0), 0)
    const freeCopies = Math.min(copies, granted)
    // A tracked copy may be the free one already claimed, so it isn't added on top.
    const have = owned && card.ids.some(id => owned.has(id)) ? 1 : 0
    rows.push({ key, name: card.name, copies, free: freeCopies, need: copies - Math.max(freeCopies, have), freeSources: sources })
  }

  // Each card comes from its best-rate booster; on a tie, the booster most of
  // the deck already comes from.
  const needed = rows.filter(r => r.need > 0)
  const pullable = needed.filter(r => table.cards[r.key].packs.length > 0)
  const usage = new Map<string, number>()
  for (const r of pullable) {
    const best = table.cards[r.key].packs[0]
    usage.set(best[0], (usage.get(best[0]) ?? 0) + 1)
  }
  const groups = new Map<string, { rate: number; copies: number }[]>()
  for (const r of pullable) {
    const packs = table.cards[r.key].packs
    const top = packs.filter(p => p[1] === packs[0][1])
    const [packKey, rate] = top.reduce((a, b) => ((usage.get(b[0]) ?? 0) > (usage.get(a[0]) ?? 0) ? b : a))
    if (!groups.has(packKey)) groups.set(packKey, [])
    groups.get(packKey)!.push({ rate, copies: r.need })
  }
  const keys = [...groups.keys()]
  const perGroup = packsAcrossBoosters(keys.map(k => groups.get(k)!), target)
  const packs = perGroup.reduce((s, n) => s + n, 0)
  let bestPack: DeckCost['bestPack'] = null
  keys.forEach((key, i) => {
    if (!bestPack || perGroup[i] > bestPack.packs) bestPack = { key, label: table.packs[key] ?? key, packs: perGroup[i] }
  })

  const points = pullable.reduce((s, r) => {
    const rarity = table.cards[r.key].rarity
    return s + (rarity ? PACK_POINT_COST[rarity] * r.need : 0)
  }, 0)

  return {
    packs,
    points,
    rows,
    freeCopies: rows.reduce((s, r) => s + r.free, 0),
    totalCopies: rows.reduce((s, r) => s + r.copies, 0),
    bestPack,
    notInPacks: needed.filter(r => table.cards[r.key].packs.length === 0),
  }
}

/** A deck key card as meta-decks-summary.json has it. */
export interface RentalMatchCard {
  name: string
  imageSet?: string
  imageNum?: number
}

/**
 * The live rental that features one of the deck's key cards: same card id, or
 * same name within the rental's set (so an older printing never matches).
 */
export function rentalForDeck(cards: readonly RentalMatchCard[], rentals: readonly RentalEntry[]): RentalEntry | null {
  for (const rental of rentals) {
    const names = new Set(rental.highlightNames.map(normName))
    for (const card of cards) {
      const id = card.imageSet && card.imageNum != null ? `${card.imageSet}-${String(card.imageNum).padStart(3, '0')}` : null
      if (id && rental.highlightCardIds.includes(id)) return rental
      if (card.imageSet === rental.set && names.has(normName(card.name))) return rental
    }
  }
  return null
}

/**
 * "Jan 27": the last day an entry is live, in Pacific time (the zone the
 * game's announcements use). Fixed locale and zone so the prerendered page
 * and the browser print the same text.
 */
export function formatUntil(end: string | null, withYear = false): string {
  if (!end) return 'permanent'
  return new Date(Date.parse(end) - 1).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'America/Los_Angeles',
  })
}

/** "Rare Candy ×1" lines for a deck's free copies, one per card, with the soonest-ending source. */
export function freeCardLines(cost: DeckCost): { name: string; copies: number; source: string; until: string; url: string }[] {
  return cost.rows
    .filter(r => r.free > 0)
    .map(r => {
      // Prefer the permanent source; otherwise the one that lasts longest.
      const src = [...r.freeSources].sort((a, b) => (b.end ? Date.parse(b.end) : Infinity) - (a.end ? Date.parse(a.end) : Infinity))[0]
      return { name: r.name, copies: r.free, source: src.source, until: formatUntil(src.end), url: src.url }
    })
}
