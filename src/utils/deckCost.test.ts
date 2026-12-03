import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import {
  deckCost,
  expectedShortfall,
  formatFreeNowGroup,
  formatFreeTime,
  formatUntil,
  FREE_PACKS_PER_WEEK,
  freeNowGroups,
  isLive,
  packsSaved,
  planSet,
  type DeckCost,
  type SetNeed,
  liveFreeCards,
  liveRentals,
  rentalForDeck,
  type CostTable,
  type FreeCardEntry,
  type RentalEntry,
} from './deckCost'
import { PACK_POINT_COST, PACK_POINTS_PER_PACK } from './packPoints'
import { FREE_CARDS, metaDecksDescription, metaDecksMeta, DESCRIPTION_MAX, DESCRIPTION_MIN } from './metaDecksMeta'
import type { MetaDeckSummary } from '../types/metaDeck'

const MISSION_URL = 'https://bulbapedia.bulbagarden.net/wiki/Mission_(TCG_Pocket)'

function entry(over: Partial<FreeCardEntry>): FreeCardEntry {
  return {
    id: 'A3-144', name: 'Rare Candy', quantity: 1, sourceType: 'mission', source: 'Solo battle missions',
    start: '2026-10-30T00:00:00Z', end: '2027-01-28T00:00:00Z', url: MISSION_URL, ...over,
  }
}

const TABLE: CostTable = {
  packs: { 'A3|Solgaleo': 'Celestial Guardians — Solgaleo', 'B1|Mega Gyarados': 'Mega Rising — Mega Gyarados' },
  cards: {
    'A3-144': { name: 'Rare Candy', category: 'trainer', rarity: 'U', ids: ['A3-144', 'A4b-314'], packs: [['A3|Solgaleo', 0.04]] },
    'B1-073': { name: 'Greninja ex', category: 'pokemon', rarity: 'RR', ids: ['B1-073'], packs: [['B1|Mega Gyarados', 0.0166]] },
    'B1-071': { name: 'Froakie', category: 'pokemon', rarity: 'C', ids: ['B1-071'], packs: [['B1|Mega Gyarados', 0.06]] },
    'A2b-111': { name: 'Poké Ball', category: 'trainer', rarity: 'UR', ids: ['A2b-111'], packs: [['A2b|Shining', 0.002]] },
    'name:Serena\'s Choice': { name: "Serena's Choice", category: 'trainer', rarity: null, ids: [], packs: [] },
  },
}

const NOW = new Date('2026-12-02T12:00:00Z')

/** Exact pmf of Bin(n, p) (small n), for brute-force checks. */
function binomPmf(n: number, p: number): number[] {
  const out: number[] = []
  for (let x = 0; x <= n; x++) {
    let c = 1
    for (let i = 0; i < x; i++) c = (c * (n - i)) / (i + 1)
    out.push(c * p ** x * (1 - p) ** (n - x))
  }
  return out
}

/** E[max(0, k − X)] by summing over the full distribution of X = Σ Bin(nᵢ, pᵢ). */
function bruteShortfall(terms: { n: number; rate: number }[], k: number): number {
  let pmf = [1]
  for (const t of terms) {
    const h = binomPmf(t.n, t.rate)
    const next = new Array(pmf.length + h.length - 1).fill(0)
    pmf.forEach((a, i) => h.forEach((b, j) => (next[i + j] += a * b)))
    pmf = next
  }
  return pmf.reduce((s, p, x) => s + p * Math.max(0, k - x), 0)
}

/** E_rem(n) for one booster, for checking the stop condition from outside. */
const eRem = (needs: SetNeed[], n: number) => needs.reduce((s, c) => s + c.cost * expectedShortfall([{ n, rate: c.boosters[0][1] }], c.copies), 0)

describe('expected shortfall E[max(0, k − X)]', () => {
  it('k = 1 is P(X = 0) = (1 − p)^n; k = 2 has the closed form 2(1−p)^n + n·p·(1−p)^(n−1)', () => {
    expect(expectedShortfall([{ n: 50, rate: 0.02 }], 1)).toBeCloseTo(0.98 ** 50, 12)
    const p = 0.0166
    for (const n of [0, 1, 10, 120, 500]) {
      expect(expectedShortfall([{ n, rate: p }], 2)).toBeCloseTo(2 * (1 - p) ** n + n * p * (1 - p) ** Math.max(0, n - 1), 12)
    }
  })

  it('matches a brute-force sum over the whole distribution, copies 1-3, several boosters', () => {
    const cases = [
      { terms: [{ n: 30, rate: 0.05 }], k: 2 },
      { terms: [{ n: 12, rate: 0.1 }, { n: 25, rate: 0.03 }], k: 2 },
      { terms: [{ n: 40, rate: 0.02 }, { n: 7, rate: 0.2 }, { n: 0, rate: 0.5 }], k: 3 },
      { terms: [{ n: 3, rate: 0.4 }], k: 5 },
    ]
    for (const { terms, k } of cases) expect(expectedShortfall(terms, k)).toBeCloseTo(bruteShortfall(terms, k), 12)
  })

  it('edge cases: no copies, no packs, rate 0 or 1, huge n', () => {
    expect(expectedShortfall([{ n: 10, rate: 0.1 }], 0)).toBe(0)
    expect(expectedShortfall([], 2)).toBe(2)
    expect(expectedShortfall([{ n: 100, rate: 0 }], 2)).toBe(2)
    expect(expectedShortfall([{ n: 1, rate: 1 }], 2)).toBe(1)
    expect(expectedShortfall([{ n: 5, rate: 1 }], 2)).toBe(0)
    const huge = expectedShortfall([{ n: 1e9, rate: 1e-6 }], 2)
    expect(huge).toBeGreaterThanOrEqual(0)
    expect(huge).toBeLessThan(1e-12)
  })
})

describe('planSet: open packs until the points earned cover the rest', () => {
  it('stops at the smallest n with 5·n ≥ E_rem(n), and reports E_rem there as points spent', () => {
    const needs: SetNeed[] = [{ cost: 500, copies: 2, boosters: [[0, 0.0166]] }, { cost: 35, copies: 2, boosters: [[0, 0.06]] }]
    const { packs: [n], points } = planSet(needs, 1)
    expect(PACK_POINTS_PER_PACK * n).toBeGreaterThanOrEqual(eRem(needs, n))
    expect(PACK_POINTS_PER_PACK * (n - 1)).toBeLessThan(eRem(needs, n - 1))
    expect(points).toBeCloseTo(eRem(needs, n), 9)
    // Fewer packs than buying both copies outright with points (1,070 points = 214 packs).
    expect(n).toBeLessThan((2 * 500 + 2 * 35) / PACK_POINTS_PER_PACK)
  })

  it('splits greedily: packs go where they cut the remaining points most', () => {
    // An ex only in booster 1, a common in both: almost every pack goes to booster 1.
    const needs: SetNeed[] = [
      { cost: 500, copies: 2, boosters: [[1, 0.0166]] },
      { cost: 35, copies: 1, boosters: [[0, 0.05], [1, 0.05]] },
    ]
    const { packs } = planSet(needs, 2)
    expect(packs[1]).toBeGreaterThan(packs[0])
    const n = packs[0] + packs[1]
    const rem = needs.reduce((s, c) => s + c.cost * expectedShortfall(c.boosters.map(([i, rate]) => ({ n: packs[i], rate })), c.copies), 0)
    expect(PACK_POINTS_PER_PACK * n).toBeGreaterThanOrEqual(rem)
  })

  it('nothing needed: 0 packs, 0 points; degenerate inputs stay finite and fast', () => {
    expect(planSet([], 2)).toEqual({ packs: [0, 0], points: 0 })
    expect(planSet([{ cost: 500, copies: 0, boosters: [[0, 0.01]] }], 1)).toEqual({ packs: [0], points: 0 })
    const t = performance.now()
    // A crown at a near-zero rate: you open ~1,000 packs (2 × 2,500 points) and buy both.
    const rare = planSet([{ cost: 2500, copies: 2, boosters: [[0, 1e-9]] }], 1)
    expect(rare.packs[0]).toBe(1000)
    expect(rare.points).toBeLessThanOrEqual(5000)
    // Past 4,096 packs the steps grow (1/64 of the count): within ~2% of the exact 10,000.
    const huge = planSet([{ cost: 2500, copies: 20, boosters: [[0, 1e-9]] }], 1)
    expect(huge.packs[0]).toBeGreaterThanOrEqual(10_000)
    expect(huge.packs[0]).toBeLessThan(10_200)
    // Very many copies of a cheap card at rate 1: a handful of packs.
    expect(planSet([{ cost: 35, copies: 3, boosters: [[0, 1]] }], 1).packs[0]).toBeLessThanOrEqual(3)
    expect(performance.now() - t).toBeLessThan(2000)
  })
})

describe('deckCost', () => {
  const live = [entry({})]

  it('one set alone: total packs = that set\'s plan; best pack = its booster', () => {
    const cost = deckCost([['B1-073', 2], ['B1-071', 2]], TABLE)
    const plan = planSet([{ cost: PACK_POINT_COST.RR, copies: 2, boosters: [[0, 0.0166]] }, { cost: PACK_POINT_COST.C, copies: 2, boosters: [[0, 0.06]] }], 1)
    expect(cost.packs).toBe(plan.packs[0])
    expect(cost.points).toBeCloseTo(plan.points, 9)
    expect(cost.bestPack).toMatchObject({ label: 'Mega Rising — Mega Gyarados', packs: plan.packs[0] })
  })

  it('expansions are independent: a deck with cards from 2 sets needs packs (and points) in each', () => {
    const both = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    const b1 = deckCost([['B1-073', 2]], TABLE)
    const a3 = deckCost([['A3-144', 2]], TABLE)
    expect(both.sets.map(s => s.set)).toEqual(['B1', 'A3'])
    expect(both.sets.every(s => s.packs > 0)).toBe(true)
    expect(both.packs).toBe(b1.packs + a3.packs)
    expect(both.points).toBeCloseTo(b1.points + a3.points, 9)
    expect(both.sets[0]).toMatchObject({ packs: b1.packs, boosters: [{ key: 'B1|Mega Gyarados', packs: b1.packs }] })
  })

  it('subtracts a partial free quantity: 2 Rare Candy, 1 free from missions → 1 to get', () => {
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE, { free: live })
    const candy = cost.rows.find(r => r.key === 'A3-144')!
    expect(candy).toMatchObject({ copies: 2, free: 1, need: 1 })
    expect(cost.freeCopies).toBe(1)
    const raw = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    expect(cost.packs).toBeLessThan(raw.packs)
    expect(packsSaved(raw, cost)).toBe(raw.packs - cost.packs)
    expect(freeNowGroups(cost)).toEqual([{ cards: ['Rare Candy ×1'], source: 'Solo battle missions', until: 'Jan 27', url: MISSION_URL }])
  })

  it('"Free now" groups by source with short labels, time-limited first', () => {
    const shop = entry({ id: 'P-A-005', name: 'Poké Ball', quantity: null, sourceType: 'shop', source: 'Shop', short: 'shop', start: null, end: null, url: 'x' })
    const sab = entry({ short: 'solo battles', quantity: 2 })
    const groups = freeNowGroups(deckCost([['A2b-111', 2], ['A3-144', 2]], TABLE, { free: [shop, sab] }))
    expect(groups.map(formatFreeNowGroup)).toEqual(['Rare Candy (solo battles, until Jan 27)', 'Poké Ball (shop)'])
  })

  it('never frees more copies than the deck runs, and adds up two sources', () => {
    const two = [entry({}), entry({ source: 'Other event', quantity: 2 })]
    expect(deckCost([['A3-144', 2]], TABLE, { free: two }).rows[0]).toMatchObject({ free: 2, need: 0 })
  })

  it('Trainers match free entries by name in any printing; Pokémon only by id', () => {
    const shop = entry({ id: 'P-A-005', name: 'Poké Ball', quantity: null, sourceType: 'shop', source: 'Shop', start: null, end: null })
    expect(deckCost([['A2b-111', 2]], TABLE, { free: [shop] }).rows[0]).toMatchObject({ free: 2, need: 0 })
    const otherFroakie = entry({ id: 'A1-087', name: 'Froakie', quantity: 2 })
    expect(deckCost([['B1-071', 2]], TABLE, { free: [otherFroakie] }).rows[0].free).toBe(0)
  })

  it('a fully free deck costs 0 packs and 0 points, with no best pack and no sets', () => {
    const free = [entry({ quantity: 2 }), entry({ id: 'B1-073', name: 'Greninja ex', quantity: 2 })]
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE, { free })
    expect(cost).toMatchObject({ packs: 0, points: 0, bestPack: null, freeCopies: 4, sets: [] })
    expect(formatFreeTime(cost.packs)).toBe('no packs needed')
  })

  it('cheap cards cost few packs: a common pair is a couple of weeks at most, far below an ex pair', () => {
    const commons = deckCost([['B1-071', 2]], TABLE)
    expect(commons.packs).toBeLessThanOrEqual((2 * PACK_POINT_COST.C) / PACK_POINTS_PER_PACK)
    expect(commons.packs).toBeLessThan(FREE_PACKS_PER_WEEK * 2)
    expect(commons.packs * 5).toBeLessThan(deckCost([['B1-073', 2]], TABLE).packs)
  })

  it('free cards never make the deck cost more (savings ≥ 0)', () => {
    const lists: [string, number][][] = [[['B1-073', 2], ['A3-144', 2]], [['A3-144', 1]], [['B1-071', 2], ['A2b-111', 1]]]
    for (const list of lists) {
      const raw = deckCost(list, TABLE)
      const withFree = deckCost(list, TABLE, { free: [entry({ quantity: 2 })] })
      expect(withFree.packs).toBeLessThanOrEqual(raw.packs)
      expect(packsSaved(raw, withFree)).toBeGreaterThanOrEqual(0)
    }
    expect(packsSaved({ packs: 10 } as DeckCost, { packs: 12 } as DeckCost)).toBe(0)
  })

  it('missing-only: a tracked card counts as one copy, not on top of a free one', () => {
    const list: [string, number][] = [['B1-073', 2], ['A3-144', 2], ['B1-071', 2]]
    const owned = new Set(['B1-073', 'A4b-314'])
    const mine = deckCost(list, TABLE, { free: live, owned })
    expect(mine.rows.map(r => [r.key, r.need])).toEqual([['B1-073', 1], ['A3-144', 1], ['B1-071', 2]])
    const noCollection = deckCost(list, TABLE, { free: live })
    expect(mine.packs).toBeLessThan(noCollection.packs)
    expect(deckCost(list, TABLE, { free: live, owned: new Set() }).packs).toBe(noCollection.packs)
  })

  it('cards in no booster are listed, not priced (the exchange only sells booster cards)', () => {
    const cost = deckCost([["name:Serena's Choice", 1], ['A3-144', 1]], TABLE)
    expect(cost.notInPacks.map(r => r.name)).toEqual(["Serena's Choice"])
    expect(cost.sets.map(s => s.set)).toEqual(['A3'])
    expect(isFinite(cost.packs)).toBe(true)
  })
})

describe('formatFreeTime: packs on the free timer (2 a day, 14 a week)', () => {
  it('weeks, rounded, up to 104; then years with one decimal', () => {
    expect(FREE_PACKS_PER_WEEK).toBe(14)
    expect(formatFreeTime(0)).toBe('no packs needed')
    expect(formatFreeTime(5)).toBe('under a week of free daily packs')
    expect(formatFreeTime(14)).toBe('about 1 week of free daily packs')
    expect(formatFreeTime(20)).toBe('about 1 week of free daily packs')
    expect(formatFreeTime(21)).toBe('about 2 weeks of free daily packs')
    expect(formatFreeTime(126)).toBe('about 9 weeks of free daily packs')
    expect(formatFreeTime(104 * 14)).toBe('about 104 weeks of free daily packs')
    expect(formatFreeTime(105 * 14)).toBe('about 2.0 years of free daily packs')
    expect(formatFreeTime(2000)).toBe('about 2.7 years of free daily packs')
  })
})

describe('expiry', () => {
  const e = entry({})
  it('before start, during, at and after end; null end is permanent', () => {
    expect(isLive(e, new Date('2026-10-29T23:59:59Z'))).toBe(false)
    expect(isLive(e, new Date('2026-10-30T00:00:00Z'))).toBe(true)
    expect(isLive(e, NOW)).toBe(true)
    expect(isLive(e, new Date('2027-01-28T00:00:00Z'))).toBe(false)
    expect(isLive(e, new Date('2027-03-01T00:00:00Z'))).toBe(false)
    expect(isLive(entry({ start: null, end: null }), new Date('2040-01-01T00:00:00Z'))).toBe(true)
  })

  it('an expired entry stops being subtracted', () => {
    const after = liveFreeCards([e], new Date('2027-02-01T00:00:00Z'))
    expect(deckCost([['A3-144', 2]], TABLE, { free: after }).rows[0].free).toBe(0)
  })

  it('rentals are never free cards', () => {
    expect(liveFreeCards([entry({ sourceType: 'rental' }), entry({ sourceType: 'promo_pack' })], NOW)).toEqual([])
  })

  it('the shipped list: current missions and the shop are live on Dec 2 2026, past gifts are not', () => {
    const live = liveFreeCards(FREE_CARDS.freeCards, NOW)
    expect(new Set(live.map(l => l.sourceType))).toEqual(new Set(['mission', 'shop']))
    expect(live.filter(l => l.sourceType === 'mission').map(l => l.name).sort()).toEqual(['Rare Candy', 'Red', 'Rocky Helmet', 'Sabrina', 'Starting Plains'])
    expect(live.filter(l => l.sourceType === 'mission').every(l => l.quantity === 1)).toBe(true)
    expect(FREE_CARDS.freeCards.filter(l => l.sourceType === 'elite_gift').every(l => !isLive(l, NOW))).toBe(true)
    // Ids in the card DB format (Promo-A isn't in the DB; matched by Trainer name).
    for (const f of FREE_CARDS.freeCards) expect(f.id).toMatch(/^(P-A|[A-C]\d[a-z]?)-\d{3}$/)
  })

  it('the end date prints as the last live day in Pacific time', () => {
    expect(formatUntil('2027-01-28T00:00:00Z')).toBe('Jan 27')
    expect(formatUntil('2026-12-16T01:00:00Z')).toBe('Dec 15')
    expect(formatUntil('2027-01-28T00:59:00Z', true)).toBe('Jan 27, 2027')
    expect(formatUntil(null)).toBe('permanent')
  })
})

describe('rentals', () => {
  const rentals = FREE_CARDS.rentals as RentalEntry[]
  const pikachuDeck = [{ name: 'Pikachu ex', imageSet: 'C1', imageNum: 43 }]
  const lugiaDeck = [{ name: 'Lugia ex', imageSet: 'C2', imageNum: 1 }]

  it('Dual Fusion rentals are live until Dec 16 01:00 UTC', () => {
    expect(rentalForDeck(pikachuDeck, liveRentals(rentals, NOW))?.deck).toBe('Pikachu ex Deck')
    expect(rentalForDeck(pikachuDeck, liveRentals(rentals, new Date('2026-12-16T01:00:00Z')))).toBeNull()
  })

  it('Silver Ocean rentals are not live before Dec 16 01:00 UTC, live after, gone after Jan 28 00:59 UTC', () => {
    expect(rentalForDeck(lugiaDeck, liveRentals(rentals, NOW))).toBeNull()
    expect(rentalForDeck(lugiaDeck, liveRentals(rentals, new Date('2026-12-16T00:59:59Z')))).toBeNull()
    expect(rentalForDeck(lugiaDeck, liveRentals(rentals, new Date('2026-12-16T01:00:00Z')))?.deck).toBe('Lugia ex Deck')
    expect(rentalForDeck(lugiaDeck, liveRentals(rentals, new Date('2027-01-28T00:59:00Z')))).toBeNull()
  })

  it('matches on the key card in the rental set only: an older Pikachu ex is not the rental', () => {
    expect(rentalForDeck([{ name: 'Pikachu ex', imageSet: 'A1', imageNum: 96 }], liveRentals(rentals, NOW))).toBeNull()
    expect(rentalForDeck([{ name: 'Lugia ex', imageSet: 'A4', imageNum: 1 }], liveRentals(rentals, new Date('2026-12-20T00:00:00Z')))).toBeNull()
  })
})

describe('metaDecksDescription', () => {
  const summary = JSON.parse(readFileSync(new URL('../../public/meta-decks-summary.json', import.meta.url), 'utf8')) as MetaDeckSummary

  it('leads with a live mission card and a computed pack count, 140-160 chars', () => {
    const d = metaDecksDescription(summary, NOW)!
    expect(d).toMatch(/^(Sabrina|Red|Rocky Helmet|Rare Candy|Starting Plains)\b.* free from solo battle missions until Jan 27, so .+ needs about [\d,]+ packs for the rest\./)
    expect(d.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN)
    expect(d.length).toBeLessThanOrEqual(DESCRIPTION_MAX)
  })

  it('falls back to the static description once the missions have ended, or without data', () => {
    const fallback = metaDecksMeta(null, NOW).description
    expect(metaDecksDescription(summary, new Date('2027-02-01T00:00:00Z'))).toBeNull()
    expect(metaDecksMeta(summary, new Date('2027-02-01T00:00:00Z')).description).toBe(fallback)
    expect(metaDecksMeta({ ...summary, costTable: undefined }, NOW).description).toBe(fallback)
  })

  it('the free source only mentions the missions it really draws from', () => {
    const only = [entry({ id: 'A1-225', name: 'Sabrina' })]
    const d = metaDecksDescription(summary, NOW, only)
    if (d) expect(d.startsWith('Sabrina is free from solo battle missions until Jan 27')).toBe(true)
  })
})
