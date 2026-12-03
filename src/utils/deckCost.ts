// What a meta deck really costs a free-to-play player: copies the deck runs,
// minus copies you can get without packs (src/data/freeCards.json), priced
// with the same per-pack rates as the rest of the site.
//
// The strategy priced is "open packs, then buy what's still missing with the
// pack points those packs earned":
//
// - Every pack opened with pack stamina earns 5 pack points for its expansion,
//   and points only buy cards of that expansion (Bulbapedia "Pack point").
//   So each expansion (set) the deck needs cards from is planned on its own;
//   total packs = the sum over sets.
// - Within a set, after n_b packs of each booster b, a needed card with k
//   copies still lacks E[max(0, k − X)] copies on average, X = Σ_b Bin(n_b, r_b)
//   (r_b = the card's per-pack rate in booster b). The expected points still
//   to spend are E_rem(n) = Σ cards cost(rarity) · E[max(0, k − X)].
// - The player opens the pack with the biggest drop in E_rem next (every pack
//   earns the same 5 points, whichever booster of the set it is), and stops at
//   the first total N = Σ n_b where the points earned cover it: 5·N ≥ E_rem(n).
//   Points spent = E_rem at that point.
//
// This is an EXPECTED cost (an average over players), not a median, and treats
// cards as independent (each card's copies are binomial on their own). The
// 2,500 point cap per set never binds: the player spends as they go. Cards no
// booster has can't be pulled and the exchange doesn't sell them either
// (Bulbapedia), so they're listed in notInPacks and left out.
//
// Sources (checked Dec 2 2026): https://bulbapedia.bulbagarden.net/wiki/Pack_point
// (5 points per stamina pack, per expansion, cap, exchange excludes non-booster
// cards), https://bulbapedia.bulbagarden.net/wiki/Rarity_(TCG_Pocket) and
// https://www.polygon.com/pokemon-tcg-pocket-guides/498088/pack-points-how-to-get-exchange-rates/
// (costs, see packPoints.ts), https://www.pokemon.com/us/features/a-guide-to-collecting-cards-and-using-wonder-picks-in-pokemon-trading-card-game-pocket
// (one free pack every 12 hours).
//
// Everything here is pure; "now" is always passed in, so the build (build
// date) and the browser (today) can each decide what's live, and tests can
// pin it.
import type { CardRarity } from '../types/card'
import { PACK_POINT_COST, PACK_POINTS_PER_PACK } from './packPoints'

export type FreeSourceType = 'elite_gift' | 'mission' | 'shop' | 'promo_pack' | 'rental'

export interface FreeCardEntry {
  /** Card id as the source prints it, in the card DB's format (A3-144; P-A-005 for Promo-A, which the DB doesn't have). */
  id: string
  name: string
  /** Copies granted; null = bought per copy (shop), so it covers every copy a deck runs. */
  quantity: number | null
  sourceType: FreeSourceType
  /** Label, e.g. "Solo battle missions". */
  source: string
  /** Shorter label for the deck cards, e.g. "solo battles"; falls back to `source`. */
  short?: string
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

/** Free packs per week: one pack every 12 hours = 2 a day (pokemon.com collecting guide), no hourglasses. */
export const FREE_PACKS_PER_WEEK = 14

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

/** One booster's packs within a set's plan. */
export interface BoosterPlan {
  key: string
  label: string
  packs: number
}

/** The plan for one expansion: packs per booster and the points spent at the stop. */
export interface SetPlan {
  set: string
  packs: number
  /** Expected pack points spent on what the packs didn't give (E_rem at the stop). */
  points: number
  boosters: BoosterPlan[]
}

export interface DeckCost {
  /** Packs to open, summed over sets (open, then buy the rest with the points earned). */
  packs: number
  /** Expected pack points spent, summed over sets. */
  points: number
  /** One entry per set with something to get, in the order the deck first needs it. */
  sets: SetPlan[]
  rows: DeckCostRow[]
  freeCopies: number
  totalCopies: number
  /** The booster that gets the most packs; null when nothing is left to get. */
  bestPack: BoosterPlan | null
  /** Needed cards no booster has (promo / event cards): not pullable, not sold for points; left out. */
  notInPacks: DeckCostRow[]
}

export interface DeckCostOptions {
  /** Live free entries; [] for the raw cost. */
  free?: readonly FreeCardEntry[]
  /** Tracked card ids; the tracker stores "have it", so an owned card counts as one copy. */
  owned?: ReadonlySet<string> | null
}

/** One term of X: n packs of a booster where the card's per-pack rate is `rate`. */
export interface PullTerm {
  n: number
  rate: number
}

/** P(Bin(n, rate) = j) for j < k (j > n are 0). */
function binomialHead(n: number, rate: number, k: number): number[] {
  const out = new Array<number>(k).fill(0)
  if (n <= 0 || rate <= 0) {
    out[0] = 1
    return out
  }
  if (rate >= 1) {
    if (n < k) out[n] = 1
    return out
  }
  const logP = Math.log(rate)
  const logQ = Math.log1p(-rate)
  let logC = 0
  for (let j = 0; j < k && j <= n; j++) {
    if (j > 0) logC += Math.log(n - j + 1) - Math.log(j)
    out[j] = Math.exp(logC + j * logP + (n - j) * logQ)
  }
  return out
}

/**
 * E[max(0, k − X)], X = Σ Bin(nᵢ, rateᵢ) independent: the copies of a card
 * still missing, on average, after these packs. = Σ_{j<k} (k − j)·P(X = j),
 * with P(X = j) for j < k from the binomials' heads convolved.
 */
export function expectedShortfall(terms: readonly PullTerm[], copies: number): number {
  const k = Math.floor(copies)
  if (k <= 0) return 0
  let pmf = new Array<number>(k).fill(0)
  pmf[0] = 1
  for (const t of terms) {
    if (t.n <= 0 || t.rate <= 0) continue
    const head = binomialHead(t.n, t.rate, k)
    const next = new Array<number>(k).fill(0)
    for (let i = 0; i < k; i++) {
      if (pmf[i] === 0) continue
      for (let j = 0; i + j < k; j++) next[i + j] += pmf[i] * head[j]
    }
    pmf = next
  }
  let e = 0
  for (let j = 0; j < k; j++) e += (k - j) * pmf[j]
  return Math.max(0, e)
}

/** A needed card within one set: points per copy, copies still needed, [booster index, rate]. */
export interface SetNeed {
  cost: number
  copies: number
  boosters: [number, number][]
}

/** Unit steps up to here, then steps of 1/64 of the count, so degenerate inputs stay fast. */
const EXACT_PACKS = 4096

/**
 * The open-then-buy plan for one set: packs per booster (same order as the
 * booster indices in `needs`) and the expected points spent at the stop.
 * Greedy: the next pack goes to the booster that lowers E_rem the most; stop
 * at the first total N with 5·N ≥ E_rem. N never exceeds E_rem(0) / 5 (plus
 * one coarse step above EXACT_PACKS), so it always ends.
 */
export function planSet(needs: readonly SetNeed[], boosterCount: number): { packs: number[]; points: number } {
  const counts = new Array<number>(boosterCount).fill(0)
  const live = needs.filter(c => c.copies > 0 && c.cost > 0 && c.boosters.some(([, r]) => r > 0))
  const shortfall = (c: SetNeed, b = -1, step = 0) =>
    expectedShortfall(c.boosters.map(([i, rate]) => ({ n: counts[i] + (i === b ? step : 0), rate })), c.copies)
  const current = live.map(c => shortfall(c))
  let remaining = live.reduce((s, c, i) => s + c.cost * current[i], 0)
  let total = 0
  const byBooster = Array.from({ length: boosterCount }, (_, b) => live.map((_, i) => i).filter(i => live[i].boosters.some(([j, r]) => j === b && r > 0)))
  while (PACK_POINTS_PER_PACK * total < remaining) {
    const step = total < EXACT_PACKS ? 1 : Math.floor(total / 64)
    let best = -1
    let bestDrop = -1
    let bestNext: number[] = []
    for (let b = 0; b < boosterCount; b++) {
      if (byBooster[b].length === 0) continue
      const next = byBooster[b].map(i => shortfall(live[i], b, step))
      const drop = byBooster[b].reduce((s, i, j) => s + live[i].cost * (current[i] - next[j]), 0)
      if (drop > bestDrop) {
        best = b
        bestDrop = drop
        bestNext = next
      }
    }
    if (best < 0) break
    byBooster[best].forEach((i, j) => (current[i] = bestNext[j]))
    counts[best] += step
    total += step
    remaining = live.reduce((s, c, i) => s + c.cost * current[i], 0)
  }
  return { packs: counts, points: remaining }
}

export function deckCost(list: readonly BuildListEntry[], table: CostTable, opts: DeckCostOptions = {}): DeckCost {
  const free = opts.free ?? []
  const owned = opts.owned ?? null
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
    rows.push({ key, name: card.name, copies, free: freeCopies, need: Math.max(0, copies - Math.max(freeCopies, have)), freeSources: sources })
  }

  const needed = rows.filter(r => r.need > 0)
  const priced = (r: DeckCostRow) => {
    const card = table.cards[r.key]
    return card.rarity != null && PACK_POINT_COST[card.rarity] > 0 && card.packs.some(p => p[1] > 0)
  }

  // Group by expansion: points are per set, so sets are planned independently.
  const sets = new Map<string, { boosters: string[]; needs: SetNeed[] }>()
  for (const r of needed.filter(priced)) {
    const card = table.cards[r.key]
    const packs = card.packs.filter(p => p[1] > 0)
    const set = packs[0][0].split('|')[0]
    if (!sets.has(set)) sets.set(set, { boosters: [], needs: [] })
    const g = sets.get(set)!
    const boosters: [number, number][] = []
    for (const [packKey, rate] of packs) {
      if (packKey.split('|')[0] !== set) continue
      let i = g.boosters.indexOf(packKey)
      if (i < 0) i = g.boosters.push(packKey) - 1
      boosters.push([i, rate])
    }
    g.needs.push({ cost: PACK_POINT_COST[card.rarity!], copies: r.need, boosters })
  }

  const plans: SetPlan[] = []
  for (const [set, g] of sets) {
    const plan = planSet(g.needs, g.boosters.length)
    plans.push({
      set,
      packs: plan.packs.reduce((s, n) => s + n, 0),
      points: plan.points,
      boosters: g.boosters.map((key, i) => ({ key, label: table.packs[key] ?? key, packs: plan.packs[i] })),
    })
  }

  let bestPack: BoosterPlan | null = null
  for (const p of plans) for (const b of p.boosters) if (b.packs > 0 && (!bestPack || b.packs > bestPack.packs)) bestPack = b

  return {
    packs: plans.reduce((s, p) => s + p.packs, 0),
    points: plans.reduce((s, p) => s + p.points, 0),
    sets: plans,
    rows,
    freeCopies: rows.reduce((s, r) => s + r.free, 0),
    totalCopies: rows.reduce((s, r) => s + r.copies, 0),
    bestPack,
    notInPacks: needed.filter(r => !priced(r)),
  }
}

/** Packs the free cards save: raw − true, never negative. */
export function packsSaved(raw: DeckCost, withFree: DeckCost): number {
  return Math.max(0, raw.packs - withFree.packs)
}

/**
 * The cost as time on the free pack timer (2 packs a day, 14 a week):
 * "about 9 weeks of free daily packs"; whole weeks up to 104, then years with
 * one decimal.
 */
export function formatFreeTime(packs: number): string {
  if (!isFinite(packs)) return 'more than a lifetime of free daily packs'
  if (packs <= 0) return 'no packs needed'
  const weeks = packs / FREE_PACKS_PER_WEEK
  if (weeks < 0.5) return 'under a week of free daily packs'
  const whole = Math.max(1, Math.round(weeks))
  if (whole <= 104) return `about ${whole} week${whole === 1 ? '' : 's'} of free daily packs`
  const years = packs / (FREE_PACKS_PER_WEEK * (365.25 / 7))
  return `about ${years.toFixed(1)} years of free daily packs`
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

/** The source as the deck card prints it: `short` if set ("solo battles", "shop"), else `source`. */
export function shortSource(entry: FreeCardEntry): string {
  return entry.short ?? entry.source
}

/** One "Free now" group: cards from the same source and end date. */
export interface FreeNowGroup {
  /** "Sabrina", or "Rare Candy ×1" when only some of the deck's copies are free. */
  cards: string[]
  source: string
  /** "Jan 27", or "permanent". */
  until: string
  url: string
}

/**
 * "Free now: Sabrina (solo battles, until Jan 27) · Poké Ball, Professor's
 * Research (shop)": the deck's free copies grouped by source and end date,
 * each card under its longest-lasting source.
 */
export function freeNowGroups(cost: DeckCost): FreeNowGroup[] {
  const groups: FreeNowGroup[] = []
  for (const r of cost.rows) {
    if (r.free <= 0) continue
    // Prefer the permanent source; otherwise the one that lasts longest.
    const src = [...r.freeSources].sort((a, b) => (b.end ? Date.parse(b.end) : Infinity) - (a.end ? Date.parse(a.end) : Infinity))[0]
    const source = shortSource(src)
    const until = formatUntil(src.end)
    const name = r.free < r.copies ? `${r.name} ×${r.free}` : r.name
    const g = groups.find(x => x.source === source && x.until === until)
    if (g) g.cards.push(name)
    else groups.push({ cards: [name], source, until, url: src.url })
  }
  // Time-limited first: that's the news.
  return groups.sort((a, b) => Number(a.until === 'permanent') - Number(b.until === 'permanent'))
}

/** "Sabrina (solo battles, until Jan 27)" */
export function formatFreeNowGroup(g: FreeNowGroup): string {
  return `${g.cards.join(', ')} (${g.source}${g.until === 'permanent' ? '' : `, until ${g.until}`})`
}
