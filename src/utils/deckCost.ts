// What a meta deck really costs a free-to-play player: copies the deck runs,
// minus copies you can get without packs (src/data/freeCards.json), priced
// with the same per-pack rates as the rest of the site.
//
// The strategy priced is "open packs, then buy what's still missing with the
// pack points those packs earned" (docs/cost-model.md):
//
// - Every pack opened with pack stamina earns 5 pack points for its expansion;
//   points only buy cards of that expansion, at most 2,500 can be held per
//   expansion, and the exchange only sells that expansion's booster cards (no
//   promo, mission or shop cards). So each expansion e the deck needs cards
//   from is its own problem, and total packs T = Σ_e T_e.
// - A needed card counts as pulled when ANY of its printings in that
//   expansion is: per booster, P(pull) = 1 − ∏(1 − pᵢ) over the printings.
//   Buying it costs its cheapest printing in that expansion (packPoints.ts).
// - T_e is the first n (packs opened in e) where
//       cost of the copies still missing ≤ min(5·n, 2,500)
//   i.e. the points saved so far buy the rest. (If more than 2,500 points'
//   worth is missing when the points reach the cap, the player buys the
//   priciest missing card then, so points are never wasted; below the cap
//   this is exactly the formula above.) Each pack goes to the booster with the
//   most points still to pull (Σ cost · P(pull) over missing cards).
// - T_e is random. A seeded Monte Carlo (mulberry32, SIM_RUNS runs per
//   expansion, seed from the expansion's needs, so the build and the browser
//   get the same numbers) gives its distribution; run i of every expansion is
//   summed into run i of T (expansions are independent: separate seeds).
//   Headline = P50 of T, plus P90 (9 in 10 players need at most that).
//
// Within a run the simulation jumps from pull to pull (geometric waiting
// times; the booster choice only changes when a card is complete), so a run
// costs a few dozen random numbers, not one per pack.
//
// Sources (checked Dec 2 2026): https://bulbapedia.bulbagarden.net/wiki/Pack_point
// (5 points per stamina pack, per expansion, 2,500 cap, exchange sells booster
// cards only), https://bulbapedia.bulbagarden.net/wiki/Rarity_(TCG_Pocket) and
// https://www.polygon.com/pokemon-tcg-pocket-guides/498088/pack-points-how-to-get-exchange-rates/
// (costs, see packPoints.ts), https://www.pokemon.com/us/features/a-guide-to-collecting-cards-and-using-wonder-picks-in-pokemon-trading-card-game-pocket
// (one free pack every 12 hours).
//
// Everything here is pure; "now" is always passed in, so the build (build
// date) and the browser (today) can each decide what's live, and tests can
// pin it.
import type { CardRarity } from '../types/card'
import { PACK_POINT_CAP, PACK_POINT_COST, PACK_POINTS_PER_PACK } from './packPoints'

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

/**
 * Where a card can come from within one expansion: the printings that are in
 * that expansion's boosters (functionally the same card: same-set reprints
 * with the same stats, or any printing of a Trainer).
 */
export interface CostOption {
  /** Expansion code, e.g. "C1". */
  set: string
  /** Rarities of those printings; buying uses the cheapest. */
  rarities: CardRarity[]
  /** [packKey, P(at least one of the printings in one pack) = 1 − ∏(1 − pᵢ)], best first. */
  packs: [string, number][]
}

/** One card in the cost table of meta-decks-summary.json (scripts/metaDeckSummary.js). */
export interface CostCard {
  name: string
  category: 'pokemon' | 'trainer'
  /** Card ids that count as this card (printings) for the tracker. */
  ids: string[]
  /** One per expansion with a booster printing; empty = promo / mission only (not counted). */
  options: CostOption[]
}

export interface CostSetInfo {
  /** "Dual Fusion" */
  name: string
  /** Pull rates estimated from the in-game offering rates (no datamined rates yet). */
  estimated?: boolean
}

export interface CostTable {
  cards: Record<string, CostCard>
  /** packKey → label ("Dual Fusion — Pikachu"). */
  packs: Record<string, string>
  /** Expansion code → name / estimated rates. */
  sets: Record<string, CostSetInfo>
}

/** [cardKey, copies] */
export type BuildListEntry = [string, number]

/** Free packs per week: one pack every 12 hours = 2 a day (pokemon.com collecting guide), no hourglasses. */
export const FREE_PACKS_PER_WEEK = 14

/** Monte Carlo runs per expansion. 5,000 stays close to a 20k-run estimate; a few ms per deck at build. */
export const SIM_RUNS = 5000
/** Fixed base seed; each expansion's seed also hashes its needs. Change it (or the model) and the cache key changes too. */
export const SIM_SEED = 0x7cc2026
/** Safety stop for degenerate inputs (a rate of 1e-9): no infinite loops. */
export const MAX_PACKS_PER_SET = 100_000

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

/**
 * What the raw cost ("without free cards") still takes off: the shop cards
 * (Poké Ball, Professor's Research…). They are bought with shop tickets, never
 * pulled, so pricing them from packs (a crown Poké Ball) would inflate it.
 */
export function shopOnly(entries: readonly FreeCardEntry[]): FreeCardEntry[] {
  return entries.filter(e => e.sourceType === 'shop')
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

// ---------------------------------------------------------------------------
// Seeded simulation

/** mulberry32: tiny, fast, deterministic PRNG; uniform in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** FNV-1a, 32 bit. */
export function hashString(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** P(at least one of these printings in one pack) = 1 − ∏(1 − pᵢ). */
export function pullChance(rates: readonly number[]): number {
  let miss = 1
  for (const p of rates) miss *= 1 - Math.min(1, Math.max(0, p))
  return 1 - miss
}

/** Nearest-rank quantile of sorted values (q = 0.5 → median). */
export function quantile(sorted: ArrayLike<number>, q: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]
}

/** One needed card within one expansion. */
export interface SetNeed {
  /** Points per copy (its cheapest printing in the expansion). */
  cost: number
  /** Copies still to get. */
  copies: number
  /** Per booster index of the expansion: P(pull) per pack (0 = not in that booster). */
  rates: number[]
}

/** One expansion simulated: packs per run (run order, for summing across sets) and averages. */
export interface SetSimulation {
  /** Packs opened in each run (T_e), in run order. */
  samples: Int32Array
  /** Average packs per booster index. */
  boosterPacks: number[]
  /** Average points spent on what wasn't pulled. */
  points: number
}

/** Index of the priciest missing card (bought when the points hit the cap). */
function priciestMissing(missing: Int32Array, cost: readonly number[]): number {
  let best = -1
  for (let i = 0; i < missing.length; i++) if (missing[i] > 0 && (best < 0 || cost[i] > cost[best])) best = i
  return best
}

/**
 * Simulate T_e. Each pack goes to the booster with the most points still to
 * pull (Σ cost · P(pull) over missing cards); every pack adds 5 points. The
 * player saves points and stops at the first n where the points held buy every
 * copy still missing: remaining ≤ min(5·n − spent, 2,500). When the points
 * reach the 2,500 cap first (only when more than 2,500 points' worth is
 * missing), they buy the priciest missing card right then instead of wasting
 * points. Runs jump from event to event: next pull (geometric waiting time per
 * missing card), cap reached, or enough points.
 */
export function simulateSet(needs: readonly SetNeed[], boosterCount: number, seed: number, runs = SIM_RUNS): SetSimulation {
  const live = needs.filter(c => c.copies > 0 && c.cost > 0 && c.rates.some(r => r > 0))
  const m = live.length
  const cost = live.map(c => c.cost)
  const copies = live.map(c => Math.floor(c.copies))
  const rate = live.map(c => Array.from({ length: boosterCount }, (_, b) => Math.min(1, Math.max(0, c.rates[b] ?? 0))))
  const logMiss = rate.map(rs => rs.map(r => (r > 0 && r < 1 ? Math.log1p(-r) : 0)))
  const rng = mulberry32(seed)
  const samples = new Int32Array(runs)
  const boosterTotals = new Array<number>(boosterCount).fill(0)
  let pointsTotal = 0
  const missing = new Int32Array(m)
  const used = new Array<number>(boosterCount).fill(0)
  const hits: number[] = []
  const fullCost = cost.reduce((s, c, i) => s + c * copies[i], 0)
  const step = PACK_POINTS_PER_PACK
  const cap = PACK_POINT_CAP

  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < m; i++) missing[i] = copies[i]
    used.fill(0)
    let remaining = fullCost
    let held = 0
    let spent = 0
    let n = 0
    for (;;) {
      if (remaining <= held) {
        spent += remaining
        break
      }
      if (n >= MAX_PACKS_PER_SET) break
      if (held >= cap) {
        // At the cap with more than that still missing: buy the priciest card now.
        const i = priciestMissing(missing, cost)
        missing[i]--
        remaining -= cost[i]
        held -= cost[i]
        spent += cost[i]
        continue
      }
      // The booster with the most points still to pull.
      let best = -1
      let bestScore = 0
      for (let b = 0; b < boosterCount; b++) {
        let score = 0
        for (let i = 0; i < m; i++) if (missing[i] > 0) score += cost[i] * rate[i][b]
        if (score > bestScore) {
          best = b
          bestScore = score
        }
      }
      // Next pull: geometric waiting time per missing card in that booster.
      let next = Infinity
      hits.length = 0
      for (let i = 0; best >= 0 && i < m; i++) {
        const r = rate[i][best]
        if (missing[i] <= 0 || r <= 0) continue
        const g = r >= 1 ? 1 : 1 + Math.floor(Math.log(1 - rng()) / logMiss[i][best])
        if (g < next) {
          next = g
          hits.length = 0
          hits.push(i)
        } else if (g === next) hits.push(i)
      }
      // Without another pull: enough points to stop (≤ cap missing), or the cap reached.
      const until = remaining <= cap ? Math.ceil((remaining - held) / step) : Math.ceil((cap - held) / step)
      const packs = Math.min(next, until, MAX_PACKS_PER_SET - n)
      used[Math.max(0, best)] += packs
      n += packs
      held = Math.min(cap, held + step * packs)
      if (packs === next) {
        for (const i of hits) {
          missing[i]--
          remaining -= cost[i]
        }
      }
    }
    samples[run] = n
    pointsTotal += spent
    for (let b = 0; b < boosterCount; b++) boosterTotals[b] += used[b]
  }
  return {
    samples,
    boosterPacks: boosterTotals.map(t => t / runs),
    points: pointsTotal / runs,
  }
}

/** One expansion in a deck's result. */
export interface SetResult {
  set: string
  /** P50 / P90 packs opened in this expansion. */
  packs: number
  p90: number
  /** Average points spent on what wasn't pulled. */
  points: number
  /** What the needed copies cost in points if none were pulled. */
  value: number
  /** [packKey, average packs], most packs first. */
  boosters: [string, number][]
}

/** The simulated part of a deck's cost; what meta-decks-summary.json caches (costCache). */
export interface DeckSimResult {
  /** P50 / P90 of total packs T = Σ_e T_e. */
  packs: number
  p90: number
  /** Average points spent, all expansions. */
  points: number
  sets: SetResult[]
}

/** One expansion's needs, ready to simulate. */
export interface SetGroup {
  set: string
  boosters: string[]
  needs: SetNeed[]
}

/** Canonical text of an expansion's needs: the seed and the cache key. */
function setSignature(g: SetGroup): string {
  const needs = g.needs.map(c => `${c.cost}x${c.copies}@${c.rates.map(r => r.toPrecision(6)).join('/')}`).sort()
  return `${g.set}[${g.boosters.join(',')}]${needs.join(';')}`
}

/** Cache key of a deck's simulation: hash of its expansions' needs (and the model's constants). */
export function deckSignature(groups: readonly SetGroup[]): string {
  const text = `v3|${SIM_RUNS}|${SIM_SEED}|` + groups.map(setSignature).sort().join('|')
  return hashString(text).toString(36) + hashString(text, 0x2c1b3c6d).toString(36)
}

const setCache = new Map<string, SetSimulation>()
const deckCache = new Map<string, DeckSimResult>()

/** Seed the cache with results computed at build time (meta-decks-summary.json costCache). */
export function primeDeckCache(entries: Record<string, DeckSimResult> | null | undefined): void {
  if (!entries) return
  for (const [key, value] of Object.entries(entries)) if (!deckCache.has(key)) deckCache.set(key, value)
}

/** A simulated (or primed) deck result by cache key. */
export function cachedSim(key: string): DeckSimResult | undefined {
  return deckCache.get(key)
}

function simulateGroup(g: SetGroup): SetSimulation {
  const sig = setSignature(g)
  let sim = setCache.get(sig)
  if (!sim) {
    sim = simulateSet(g.needs, g.boosters.length, hashString(sig, SIM_SEED))
    setCache.set(sig, sim)
  }
  return sim
}

/** Simulate a deck's expansions (or take the cached result) and combine them: T = Σ_e T_e per run. */
export function simulateDeck(groups: readonly SetGroup[]): DeckSimResult {
  const key = deckSignature(groups)
  const cached = deckCache.get(key)
  if (cached) return cached
  const total = new Float64Array(SIM_RUNS)
  const sets: SetResult[] = []
  for (const g of groups) {
    const sim = simulateGroup(g)
    for (let i = 0; i < SIM_RUNS; i++) total[i] += sim.samples[i]
    const sorted = Int32Array.from(sim.samples).sort()
    sets.push({
      set: g.set,
      packs: quantile(sorted, 0.5),
      p90: quantile(sorted, 0.9),
      points: Math.round(sim.points),
      value: g.needs.reduce((s, c) => s + c.cost * c.copies, 0),
      boosters: g.boosters
        .map((k, i): [string, number] => [k, Math.round(sim.boosterPacks[i] * 10) / 10])
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1]),
    })
  }
  total.sort()
  const result: DeckSimResult = {
    packs: groups.length ? quantile(total, 0.5) : 0,
    p90: groups.length ? quantile(total, 0.9) : 0,
    points: sets.reduce((s, x) => s + x.points, 0),
    sets,
  }
  deckCache.set(key, result)
  return result
}

// ---------------------------------------------------------------------------
// Deck cost

export interface DeckCostRow {
  key: string
  name: string
  copies: number
  /** Copies covered by live free entries. */
  free: number
  /** Copies still to get (after free cards, and after owned cards when a collection was given). */
  need: number
  freeSources: FreeCardEntry[]
  /** The expansion the missing copies are priced in; null when none are missing or it can't be pulled. */
  set: string | null
}

/** One booster's packs within an expansion's plan. */
export interface BoosterPlan {
  key: string
  label: string
  /** Average packs of this booster. */
  packs: number
}

/** One expansion in the cost: P50/P90 packs and the points. */
export interface SetPlan {
  set: string
  name: string
  estimated: boolean
  packs: number
  p90: number
  /** Average points spent on what the packs didn't give. */
  points: number
  /** Points the needed copies cost if none were pulled ("pull or buy for P points"). */
  value: number
  boosters: BoosterPlan[]
}

export interface DeckCost {
  /** P50 packs, summed over expansions run by run (open, then buy the rest with the points earned). */
  packs: number
  /** P90 packs: 9 in 10 players need at most this. */
  p90: number
  /** Average pack points spent, all expansions. */
  points: number
  /** One entry per expansion with something to get, most packs first. */
  sets: SetPlan[]
  rows: DeckCostRow[]
  freeCopies: number
  totalCopies: number
  /** The booster that gets the most packs; null when nothing is left to get. */
  bestPack: BoosterPlan | null
  /** Needed cards no booster has (promo / mission / shop only): not pullable, not sold for points; not counted. */
  notInPacks: DeckCostRow[]
  /** Some expansion's pull rates are estimates. */
  estimated: boolean
  /** Cache key of the simulation (meta-decks-summary.json costCache). */
  simKey: string
}

export interface DeckCostOptions {
  /** Live free entries subtracted per copy; shopOnly(live) for the raw cost. */
  free?: readonly FreeCardEntry[]
  /** Tracked card ids; each distinct owned printing counts as one copy, capped at the deck's count. */
  owned?: ReadonlySet<string> | null
}

/** Best pull chance of an option in any one booster. */
const bestRate = (o: CostOption) => o.packs.reduce((m, p) => Math.max(m, p[1]), 0)

/** Cheapest points price of an option's printings. */
export function optionCost(o: CostOption): number {
  const costs = o.rarities.map(r => PACK_POINT_COST[r]).filter(c => c > 0)
  return costs.length ? Math.min(...costs) : 0
}

const usable = (o: CostOption) => bestRate(o) > 0 && optionCost(o) > 0

/** Prefer the cheaper printing, then the better pull chance, then the set code (stable, not list-order). */
function preferOption(a: CostOption, b: CostOption): CostOption {
  const ca = optionCost(a), cb = optionCost(b)
  if (ca !== cb) return ca < cb ? a : b
  const ra = bestRate(a), rb = bestRate(b)
  if (ra !== rb) return ra > rb ? a : b
  return a.set <= b.set ? a : b
}

/** Options that can be bought at this card's cheapest exchange cost. A card never joins a more expensive set. */
function cheapestOptions(opts: readonly CostOption[]): CostOption[] {
  if (!opts.length) return []
  const min = Math.min(...opts.map(optionCost))
  return opts.filter(o => optionCost(o) === min)
}

/**
 * Which expansion each missing card is priced in. A card is only ever priced
 * in a set where it can be bought at its cheapest exchange cost (Elesa is
 * 70 points as a B3b uncommon, not 1,250 as a B4b special-art rare). Cards
 * with one cheapest set go there and "anchor" that set. Multi-set cards then
 * join an already-anchored set when that set is also one of their cheapest
 * options (best pull chance, then set code). If some still have no anchored
 * cheapest set, a new set is opened — the one the most remaining cards can
 * use at their cheapest cost, ties broken the same way. The deck list's
 * order doesn't change the result. Points never move between expansions.
 */
function chooseSets(rows: readonly DeckCostRow[], table: CostTable): Map<string, CostOption> {
  const chosen = new Map<string, CostOption>()
  const anchored = new Set<string>()
  const multi: DeckCostRow[] = []
  for (const r of rows) {
    const cheap = cheapestOptions(table.cards[r.key].options.filter(usable))
    if (cheap.length === 1) {
      chosen.set(r.key, cheap[0])
      anchored.add(cheap[0].set)
    } else if (cheap.length > 1) multi.push(r)
  }

  const cheapOf = (r: DeckCostRow) => cheapestOptions(table.cards[r.key].options.filter(usable))

  const assignJoinable = () => {
    for (const r of multi) {
      if (chosen.has(r.key)) continue
      const inDeck = cheapOf(r).filter(o => anchored.has(o.set))
      if (inDeck.length) chosen.set(r.key, inDeck.reduce(preferOption))
    }
  }
  assignJoinable()

  const remaining = () => multi.filter(r => !chosen.has(r.key))
  while (remaining().length) {
    const scores = new Map<string, { n: number; best: CostOption }>()
    for (const r of remaining()) {
      for (const o of cheapOf(r)) {
        const cur = scores.get(o.set)
        if (!cur) scores.set(o.set, { n: 1, best: o })
        else {
          cur.n++
          cur.best = preferOption(cur.best, o)
        }
      }
    }
    let pick: { set: string; n: number; best: CostOption } | null = null
    for (const [set, v] of scores) {
      const cand = { set, n: v.n, best: v.best }
      if (!pick) pick = cand
      else if (cand.n !== pick.n) pick = cand.n > pick.n ? cand : pick
      else pick = preferOption(cand.best, pick.best) === cand.best ? cand : pick
    }
    if (!pick) break
    anchored.add(pick.set)
    assignJoinable()
  }
  return chosen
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
    // The tracker records "have it" per printing, not a total copy count:
    // each distinct owned printing is one copy, capped at the deck's count.
    // Those copies may be the free ones already claimed, so they aren't added
    // on top of free copies; the copies still missing stay priced.
    const have = owned ? Math.min(copies, card.ids.filter(id => owned.has(id)).length) : 0
    const need = Math.max(0, copies - Math.max(freeCopies, have))
    rows.push({ key, name: card.name, copies, free: freeCopies, need, freeSources: sources, set: null })
  }

  const needed = rows.filter(r => r.need > 0)
  const chosen = chooseSets(needed, table)
  const groups = new Map<string, SetGroup>()
  for (const r of needed) {
    const opt = chosen.get(r.key)
    if (!opt) continue
    r.set = opt.set
    if (!groups.has(opt.set)) groups.set(opt.set, { set: opt.set, boosters: [], needs: [] })
    const g = groups.get(opt.set)!
    const rates: number[] = []
    for (const [packKey, rate] of opt.packs) {
      let i = g.boosters.indexOf(packKey)
      if (i < 0) i = g.boosters.push(packKey) - 1
      rates[i] = rate
    }
    g.needs.push({ cost: optionCost(opt), copies: r.need, rates })
  }
  for (const g of groups.values()) for (const c of g.needs) c.rates = g.boosters.map((_, i) => c.rates[i] ?? 0)
  // Sorted by code so the same needs give the same cache key in any order.
  const sorted = [...groups.values()].sort((a, b) => (a.set < b.set ? -1 : a.set > b.set ? 1 : 0))
  const sim = simulateDeck(sorted)

  const sets: SetPlan[] = sim.sets
    .map(s => ({
      set: s.set,
      name: table.sets?.[s.set]?.name ?? s.set,
      estimated: !!table.sets?.[s.set]?.estimated,
      packs: s.packs,
      p90: s.p90,
      points: s.points,
      value: s.value,
      boosters: s.boosters.map(([key, packs]) => ({ key, label: table.packs[key] ?? key, packs })),
    }))
    .sort((a, b) => b.packs - a.packs || a.set.localeCompare(b.set))

  let bestPack: BoosterPlan | null = null
  for (const p of sets) for (const b of p.boosters) if (b.packs > 0 && (!bestPack || b.packs > bestPack.packs)) bestPack = b

  return {
    packs: sim.packs,
    p90: sim.p90,
    points: sim.points,
    sets,
    rows,
    freeCopies: rows.reduce((s, r) => s + r.free, 0),
    totalCopies: rows.reduce((s, r) => s + r.copies, 0),
    bestPack,
    notInPacks: needed.filter(r => r.set == null),
    estimated: sets.some(s => s.estimated),
    simKey: deckSignature(sorted),
  }
}

/** Packs the free cards save: raw − true, never negative. */
export function packsSaved(raw: DeckCost, withFree: DeckCost): number {
  return Math.max(0, raw.packs - withFree.packs)
}

/** Weeks on the free pack timer (one pack every 12 h = 14 a week). */
export function packsToWeeks(packs: number): number {
  return packs / FREE_PACKS_PER_WEEK
}

/**
 * The cost as time on the free pack timer (2 packs a day, 14 a week):
 * "about 9 weeks of free daily packs"; whole weeks up to 104, then years with
 * one decimal.
 */
export function formatFreeTime(packs: number): string {
  if (!isFinite(packs)) return 'more than a lifetime of free daily packs'
  if (packs <= 0) return 'no packs needed'
  const weeks = packsToWeeks(packs)
  if (weeks < 0.5) return 'under a week of free daily packs'
  const whole = Math.max(1, Math.round(weeks))
  if (whole <= 104) return `about ${whole} week${whole === 1 ? '' : 's'} of free daily packs`
  const years = packs / (FREE_PACKS_PER_WEEK * (365.25 / 7))
  return `about ${years.toFixed(1)} years of free daily packs`
}

/** The weeks half of the F2P tag, with no trailing middot. */
export function formatF2pWeeks(packs: number): string {
  if (!isFinite(packs)) return 'F2P: —'
  if (packs <= 0) return 'F2P: no packs needed'
  const weeks = Math.round(packsToWeeks(packs))
  if (weeks <= 0) return 'F2P: under a week'
  return `F2P: about ${weeks} week${weeks === 1 ? '' : 's'}`
}

/**
 * Compact per-deck tag: "F2P: about N weeks · Best pack — X".
 * N is P50 packs ÷ 14, rounded (one free pack every 12 hours).
 * An em dash separates the pack name so a colon in the name (Deluxe Pack: Mega) is not a double colon.
 */
export function formatF2pTag(packs: number, bestPack: string | null | undefined): string {
  const cost = formatF2pWeeks(packs)
  return packs > 0 && bestPack ? `${cost} · Best pack — ${bestPack}` : cost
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
