import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import {
  deckCost,
  formatF2pTag,
  formatFreeTime,
  FREE_PACKS_PER_WEEK,
  isLive,
  mulberry32,
  packsToWeeks,
  pullChance,
  quantile,
  simulateSet,
  SIM_RUNS,
  liveFreeCards,
  liveRentals,
  rentalForDeck,
  type CostOption,
  type CostTable,
  type FreeCardEntry,
  type RentalEntry,
} from './deckCost'
import { PACK_POINT_CAP, PACK_POINT_COST, PACK_POINTS_PER_PACK } from './packPoints'
import { FREE_CARDS, metaDecksMeta, metaDecksTitle, sortMetaDecks, yourPacks, DESCRIPTION_MAX } from './metaDecksMeta'
import type { MetaDeckSummary } from '../types/metaDeck'
import type { CardRarity } from '../types/card'

const MISSION_URL = 'https://bulbapedia.bulbagarden.net/wiki/Mission_(TCG_Pocket)'

function entry(over: Partial<FreeCardEntry>): FreeCardEntry {
  return {
    id: 'A3-144', name: 'Rare Candy', quantity: 1, sourceType: 'mission', source: 'Solo battle missions',
    start: '2026-10-30T00:00:00Z', end: '2027-01-28T00:00:00Z', url: MISSION_URL, ...over,
  }
}

const opt = (set: string, rarities: CardRarity[], packs: [string, number][]): CostOption => ({ set, rarities, packs })
const SHOP_BALL = entry({ id: 'P-A-005', name: 'Poké Ball', quantity: null, sourceType: 'shop', source: 'Shop', short: 'shop', start: null, end: null, url: 'x' })

const TABLE: CostTable = {
  packs: {
    'A3|Solgaleo': 'Celestial Guardians — Solgaleo', 'B1|Mega Gyarados': 'Mega Rising — Mega Gyarados', 'A2b|Shining': 'Shining Revelry',
    'C1|Pikachu': 'Dual Fusion — Pikachu', 'C1|Mewtwo': 'Dual Fusion — Mega Mewtwo X', 'A4b|Deluxe': 'Deluxe Pack: ex',
  },
  sets: { A3: { name: 'Celestial Guardians' }, B1: { name: 'Mega Rising' }, A2b: { name: 'Shining Revelry' }, C1: { name: 'Dual Fusion', estimated: true }, A4b: { name: 'Deluxe Pack: ex' } },
  cards: {
    'A3-144': { name: 'Rare Candy', category: 'trainer', ids: ['A3-144', 'A4b-314'], options: [opt('A3', ['U'], [['A3|Solgaleo', 0.04]])] },
    'B1-073': { name: 'Greninja ex', category: 'pokemon', ids: ['B1-073'], options: [opt('B1', ['RR'], [['B1|Mega Gyarados', 0.0166]])] },
    'B1-071': { name: 'Froakie', category: 'pokemon', ids: ['B1-071'], options: [opt('B1', ['C'], [['B1|Mega Gyarados', 0.06]])] },
    // The shop Poké Ball's only booster printing is a crown.
    'A2b-111': { name: 'Poké Ball', category: 'trainer', ids: ['A2b-111'], options: [opt('A2b', ['UR'], [['A2b|Shining', 0.002]])] },
    // A Giratina-like card: RR + IM printings in one booster; buying takes the RR.
    'A2b-035': { name: 'Giratina ex', category: 'pokemon', ids: ['A2b-035', 'A2b-096'], options: [opt('A2b', ['IM', 'RR'], [['A2b|Shining', pullChance([0.0111, 0.0107])]])] },
    'C1-085': { name: 'Mega Tyranitar ex', category: 'pokemon', ids: ['C1-085', 'C1-160', 'C1-178'], options: [opt('C1', ['RR'], [['C1|Mewtwo', 0.0139]])] },
    'C1-123': { name: 'Eviolite', category: 'trainer', ids: ['C1-123'], options: [opt('C1', ['U'], [['C1|Pikachu', 0.064], ['C1|Mewtwo', 0.064]])] },
    // A Trainer in two expansions: priced where the deck already opens packs.
    'B1-225': { name: 'Copycat', category: 'trainer', ids: ['B1-225', 'A4b-300'], options: [opt('A4b', ['U'], [['A4b|Deluxe', 0.05]]), opt('B1', ['U'], [['B1|Mega Gyarados', 0.045]])] },
    // Two multi-set cards that share A4b; MultiB alone would pick C1 (slightly better rate).
    'name:MultiA': { name: 'MultiA', category: 'trainer', ids: ['M-A'], options: [opt('A4b', ['U'], [['A4b|Deluxe', 0.05]]), opt('A3', ['U'], [['A3|Solgaleo', 0.01]])] },
    'name:MultiB': { name: 'MultiB', category: 'trainer', ids: ['M-B'], options: [opt('A4b', ['U'], [['A4b|Deluxe', 0.04]]), opt('C1', ['U'], [['C1|Pikachu', 0.045]])] },
    // Cheap uncommon in set X, expensive rare in the set most other cards share (Y).
    'name:Elesa': { name: 'Elesa', category: 'trainer', ids: ['B3b-066', 'B4b-422'], options: [opt('A3', ['U'], [['A3|Solgaleo', 0.04]]), opt('C1', ['SR'], [['C1|Mewtwo', 0.02]])] },
    "name:Serena's Choice": { name: "Serena's Choice", category: 'trainer', ids: [], options: [] },
  },
}

const NOW = new Date('2026-12-02T12:00:00Z')
const one = (cost: number, copies: number, rate: number) => ({ cost, copies, rates: [rate] })

describe('seeded simulation', () => {
  it('mulberry32 and simulateSet are deterministic for a seed, and differ across seeds', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    for (let i = 0; i < 5; i++) expect(a()).toBe(b())
    const needs = [one(500, 2, 0.0166), one(35, 2, 0.06)]
    expect(simulateSet(needs, 1, 7).samples).toEqual(simulateSet(needs, 1, 7).samples)
    expect(simulateSet(needs, 1, 7).samples).not.toEqual(simulateSet(needs, 1, 8).samples)
    expect(deckCost([['B1-073', 2]], TABLE)).toEqual(deckCost([['B1-073', 2]], TABLE))
  })

  it('pull chance over all printings: 1 − ∏(1 − pᵢ); two Giratina-like printings ≈ 0.0218', () => {
    expect(pullChance([0.0111, 0.0107])).toBeCloseTo(0.0218, 3)
    expect(pullChance([0.0111])).toBeCloseTo(0.0111, 12)
    expect(pullChance([])).toBe(0)
    // More printings, fewer packs.
    const both = simulateSet([one(500, 1, pullChance([0.0111, 0.0107]))], 1, 1)
    const single = simulateSet([one(500, 1, 0.0111)], 1, 1)
    expect(quantile(Int32Array.from(both.samples).sort(), 0.5)).toBeLessThan(quantile(Int32Array.from(single.samples).sort(), 0.5))
  })

  it('stopping time: stops at the first n where the points saved buy what is still missing', () => {
    // Rate 0: never pulled, so exactly cost / 5 packs and all of it bought.
    const sim = simulateSet([one(500, 1, 1e-12)], 1, 3, 50)
    expect([...sim.samples].every(n => n === 100)).toBe(true)
    expect(sim.points).toBe(500)
    // Rate 1: pulled in the first pack, nothing bought.
    const sure = simulateSet([one(500, 2, 1)], 1, 3, 50)
    expect([...sure.samples].every(n => n === 2)).toBe(true)
    expect(sure.points).toBe(0)
    // Never more than buying everything outright.
    const mixed = simulateSet([one(500, 2, 0.0166), one(35, 2, 0.06)], 1, 3)
    expect(Math.max(...mixed.samples)).toBeLessThanOrEqual(1070 / PACK_POINTS_PER_PACK)
  })

  it('a crown-heavy set obeys the 2,500 point cap: points held never exceed it, the priciest card is bought at the cap', () => {
    // Two crowns nobody pulls: 5,000 points' worth can't be saved up at once.
    // At 500 packs (2,500 points) one crown is bought, at 1,000 the other.
    const sim = simulateSet([one(PACK_POINT_COST.UR, 2, 1e-12)], 1, 5, 20)
    expect(PACK_POINT_CAP).toBe(2500)
    expect([...sim.samples].every(n => n === 1000)).toBe(true)
    expect(sim.points).toBe(5000)
    // One crown + commons over the cap: still finite.
    const mix = simulateSet([one(2500, 1, 1e-12), one(150, 2, 1e-12)], 1, 5, 20)
    expect([...mix.samples].every(n => n === (2500 + 300) / 5)).toBe(true)
  })

  it('degenerate inputs stay finite and fast', () => {
    const t = performance.now()
    expect([...simulateSet([], 1, 1, 10).samples]).toEqual(new Array(10).fill(0))
    expect([...simulateSet([one(500, 0, 0.01)], 1, 1, 10).samples]).toEqual(new Array(10).fill(0))
    const huge = simulateSet([one(2500, 20, 1e-9)], 1, 1, 10)
    expect([...huge.samples].every(n => n === 10_000)).toBe(true)
    expect(performance.now() - t).toBeLessThan(2000)
  })

  it('greedy booster choice: packs go to the booster with the most points to pull', () => {
    const sim = simulateSet([{ cost: 500, copies: 2, rates: [0, 0.0166] }, { cost: 35, copies: 1, rates: [0.05, 0.05] }], 2, 9)
    expect(sim.boosterPacks[1]).toBeGreaterThan(sim.boosterPacks[0])
  })
})

describe('deckCost', () => {
  const live = [entry({})]

  it('an all-commons deck stops fast; far below an ex pair', () => {
    const commons = deckCost([['B1-071', 2]], TABLE)
    expect(commons.packs).toBeGreaterThan(0)
    expect(commons.p90).toBeLessThanOrEqual((2 * PACK_POINT_COST.C) / PACK_POINTS_PER_PACK)
    expect(commons.packs * 5).toBeLessThan(deckCost([['B1-073', 2]], TABLE).packs)
  })

  it('two expansions: T = T_A + T_B run by run (not each sized to 50% then added)', () => {
    const both = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    const b1 = deckCost([['B1-073', 2]], TABLE)
    const a3 = deckCost([['A3-144', 2]], TABLE)
    expect(both.sets.map(s => s.set).sort()).toEqual(['A3', 'B1'])
    expect(both.sets.find(s => s.set === 'B1')).toMatchObject({ packs: b1.packs, p90: b1.p90 })
    expect(both.sets.find(s => s.set === 'A3')).toMatchObject({ packs: a3.packs, p90: a3.p90 })
    // Medians of independent sums: between the larger part and the sum of the parts, and so are the P90s.
    expect(both.packs).toBeGreaterThanOrEqual(Math.max(b1.packs, a3.packs))
    expect(both.packs).toBeLessThanOrEqual(b1.packs + a3.packs + 1)
    expect(both.p90).toBeLessThan(b1.p90 + a3.p90)
    expect(both.points).toBe(b1.points + a3.points)
  })

  it('no pooling across expansions: each set pays its own cards with its own points', () => {
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    for (const s of cost.sets) expect(s.points).toBeLessThanOrEqual(s.value)
    expect(cost.sets.find(s => s.set === 'A3')!.value).toBe(2 * PACK_POINT_COST.U)
    expect(cost.sets.find(s => s.set === 'B1')!.value).toBe(2 * PACK_POINT_COST.RR)
  })

  it('points price the cheapest printing in the expansion (RR, not the IM)', () => {
    const cost = deckCost([['A2b-035', 1]], TABLE)
    expect(cost.sets[0].value).toBe(PACK_POINT_COST.RR)
    expect(cost.sets[0].p90).toBeLessThanOrEqual(PACK_POINT_COST.RR / PACK_POINTS_PER_PACK)
  })

  it('a card in two expansions goes where the deck already opens packs, by cost then rate, not list order', () => {
    expect(deckCost([['B1-225', 1], ['B1-073', 2]], TABLE).rows[0].set).toBe('B1')
    expect(deckCost([['B1-073', 2], ['B1-225', 1]], TABLE).rows.find(r => r.key === 'B1-225')!.set).toBe('B1')
    // Alone: cheapest, then best pull chance, then set code. Both options are U; A4b has the better rate.
    expect(deckCost([['B1-225', 1]], TABLE).rows[0].set).toBe('A4b')
  })

  it('two multi-set cards share the set the most of them can use, regardless of list order', () => {
    expect(deckCost([['name:MultiB', 1]], TABLE).rows[0].set).toBe('C1')
    const together = deckCost([['name:MultiA', 1], ['name:MultiB', 1]], TABLE)
    expect(together.rows.map(r => [r.key, r.set])).toEqual([['name:MultiA', 'A4b'], ['name:MultiB', 'A4b']])
    const reversed = deckCost([['name:MultiB', 1], ['name:MultiA', 1]], TABLE)
    expect(reversed.rows.map(r => [r.key, r.set])).toEqual([['name:MultiB', 'A4b'], ['name:MultiA', 'A4b']])
  })

  it('a card only joins a set at its cheapest cost, even if most other cards share a pricier set', () => {
    // Elesa is 70 points in A3 and 1,250 in C1. C1-085 and C1-123 only exist in C1.
    const cost = deckCost([['name:Elesa', 1], ['C1-085', 2], ['C1-123', 2]], TABLE)
    expect(cost.rows.find(r => r.key === 'name:Elesa')).toMatchObject({ set: 'A3' })
    expect(cost.sets.map(s => s.set).sort()).toEqual(['A3', 'C1'])
    expect(cost.sets.find(s => s.set === 'A3')!.value).toBe(PACK_POINT_COST.U)
    expect(deckCost([['C1-085', 2], ['C1-123', 2], ['name:Elesa', 1]], TABLE).rows.find(r => r.key === 'name:Elesa')!.set).toBe('A3')
  })

  it('subtracts a partial free quantity: 2 Rare Candy, 1 free from missions → 1 to get', () => {
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE, { free: live })
    expect(cost.rows.find(r => r.key === 'A3-144')).toMatchObject({ copies: 2, free: 1, need: 1 })
    expect(cost.freeCopies).toBe(1)
    const raw = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    expect(cost.packs).toBeLessThanOrEqual(raw.packs)
    expect(cost.sets.find(s => s.set === 'A3')!.value).toBeLessThan(raw.sets.find(s => s.set === 'A3')!.value)
  })

  it('never frees more copies than the deck runs, and adds up two sources', () => {
    const two = [entry({}), entry({ source: 'Other event', quantity: 2 })]
    expect(deckCost([['A3-144', 2]], TABLE, { free: two }).rows[0]).toMatchObject({ free: 2, need: 0 })
  })

  it('Trainers match free entries by name in any printing; Pokémon only by id', () => {
    expect(deckCost([['A2b-111', 2]], TABLE, { free: [SHOP_BALL] }).rows[0]).toMatchObject({ free: 2, need: 0 })
    const otherFroakie = entry({ id: 'A1-087', name: 'Froakie', quantity: 2 })
    expect(deckCost([['B1-071', 2]], TABLE, { free: [otherFroakie] }).rows[0].free).toBe(0)
  })

  it('a fully free deck costs 0 packs and 0 points, with no best pack and no sets', () => {
    const free = [entry({ quantity: 2 }), entry({ id: 'B1-073', name: 'Greninja ex', quantity: 2 })]
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE, { free })
    expect(cost).toMatchObject({ packs: 0, p90: 0, points: 0, bestPack: null, freeCopies: 4, sets: [] })
    expect(formatFreeTime(cost.packs)).toBe('no packs needed')
  })

  it('free cards never make the deck cost more', () => {
    const lists: [string, number][][] = [[['B1-073', 2], ['A3-144', 2]], [['A3-144', 1]], [['B1-071', 2], ['A2b-111', 1]]]
    for (const list of lists) {
      const raw = deckCost(list, TABLE, { free: [SHOP_BALL] })
      const withFree = deckCost(list, TABLE, { free: [SHOP_BALL, entry({ quantity: 2 })] })
      expect(withFree.packs).toBeLessThanOrEqual(raw.packs)
    }
  })

  it('owning one printing of a 2-of covers both copies (the tracker stores have-it, not counts)', () => {
    const mine = deckCost([['B1-073', 2]], TABLE, { owned: new Set(['B1-073']) })
    expect(mine.rows[0]).toMatchObject({ copies: 2, need: 0 })
    expect(mine.packs).toBe(0)
    // Any printing counts (A4b-314 is another Rare Candy printing); untracked cards stay priced.
    const list: [string, number][] = [['B1-073', 2], ['A3-144', 2], ['B1-071', 2]]
    const withFree = deckCost(list, TABLE, { free: live, owned: new Set(['A4b-314']) })
    expect(withFree.rows.map(r => [r.key, r.need])).toEqual([['B1-073', 2], ['A3-144', 0], ['B1-071', 2]])
    expect(deckCost(list, TABLE, { free: live, owned: new Set() }).packs).toBe(deckCost(list, TABLE, { free: live }).packs)
  })

  it('one tracked printing is as good as several', () => {
    for (const owned of [['C1-085'], ['C1-160'], ['C1-085', 'C1-160'], ['C1-085', 'C1-160', 'C1-178']]) {
      expect(deckCost([['C1-085', 2]], TABLE, { owned: new Set(owned) }).rows[0]).toMatchObject({ copies: 2, need: 0, free: 0 })
    }
  })

  it('promo / mission / shop-only cards are not counted, and listed', () => {
    const cost = deckCost([["name:Serena's Choice", 1], ['A3-144', 1]], TABLE)
    expect(cost.notInPacks.map(r => r.name)).toEqual(["Serena's Choice"])
    expect(cost.sets.map(s => s.set)).toEqual(['A3'])
    expect(isFinite(cost.packs)).toBe(true)
  })

  it('flags expansions with estimated pull rates; best pack = the booster with most packs', () => {
    const cost = deckCost([['C1-085', 2], ['C1-123', 2]], TABLE)
    expect(cost.estimated).toBe(true)
    expect(cost.sets[0]).toMatchObject({ name: 'Dual Fusion', estimated: true })
    expect(cost.bestPack?.label).toBe('Dual Fusion — Mega Mewtwo X')
    expect(deckCost([['B1-071', 2]], TABLE).estimated).toBe(false)
  })
})

describe('reviewer check: real decks from the built summary', () => {
  const summary = JSON.parse(readFileSync(new URL('../../public/meta-decks-summary.json', import.meta.url), 'utf8')) as MetaDeckSummary
  const live = liveFreeCards(FREE_CARDS.freeCards, NOW)
  // Reviewer's independent Monte Carlo (20k runs, F2P, live free cards removed): P50 / P90.
  // Mega Tyranitar ex is about 160 / 200 once Larvitar's two Dual Fusion (C1) printings are counted together.
  const cases: [string, number, number][] = [
    ['Greninja Giratina ex', 188, 249],
    ['Mega Tyranitar ex', 160, 200],
    ['Vespiquen ex Shuckle ex', 329, 427],
  ]
  for (const [name, p50, p90] of cases) {
    it(`${name}: P50 ≈ ${p50}, P90 ≈ ${p90} (±15%)`, () => {
      const deck = summary.decks.find(d => d.name === name)!
      const cost = deckCost(deck.buildList!, summary.costTable!, { free: live })
      expect(Math.abs(cost.packs - p50) / p50).toBeLessThan(0.15)
      expect(Math.abs(cost.p90 - p90) / p90).toBeLessThan(0.15)
    })
  }

  it('owning C1-085 (or C1-160) of Mega Tyranitar ex covers both Larvitar copies (about 89 / 106)', () => {
    const deck = summary.decks.find(d => d.name === 'Mega Tyranitar ex')!
    const both = deckCost(deck.buildList!, summary.costTable!, { free: live, owned: new Set(['C1-085', 'C1-160']) })
    expect(both.rows.find(r => r.key === 'C1-085')).toMatchObject({ copies: 2, need: 0 })
    expect(Math.abs(both.packs - 89) / 89).toBeLessThan(0.15)
    expect(Math.abs(both.p90 - 106) / 106).toBeLessThan(0.15)
    const one = deckCost(deck.buildList!, summary.costTable!, { free: live, owned: new Set(['C1-085']) })
    expect(one.rows.find(r => r.key === 'C1-085')!.need).toBe(0)
    expect(one.packs).toBe(both.packs)
  })

  it('Giratina ex counts all its Shining Revelry printings (≈ 0.0218 a pack)', () => {
    const giratina = Object.values(summary.costTable!.cards).find(c => c.name === 'Giratina ex' && c.ids.includes('A2b-035'))!
    const a2b = giratina.options.find(o => o.set === 'A2b')!
    expect(a2b.packs[0][1]).toBeCloseTo(0.0218, 3)
    expect(a2b.rarities).toContain('RR')
  })

  it('the build cache matches a fresh simulation, and is used for the first render', () => {
    expect(summary.costCache && Object.keys(summary.costCache).length).toBeGreaterThan(0)
    const deck = summary.decks.find(d => d.meetsSampleGate)!
    const cost = deckCost(deck.buildList!, summary.costTable!, { free: liveFreeCards(FREE_CARDS.freeCards, new Date(summary.costsAt!)) })
    expect(summary.costCache![cost.simKey]).toMatchObject({ packs: cost.packs, p90: cost.p90 })
    expect(SIM_RUNS).toBeGreaterThanOrEqual(2000)
  })

  // Each call runs in fresh modules, so nothing is cached: these are what the
  // browser computes on a direct load.
  const freshCost = async (list: [string, number][], table: CostTable, at: Date) => {
    vi.resetModules()
    const m = await import('./deckCost')
    const c = m.deckCost(list, table, { free: m.liveFreeCards(FREE_CARDS.freeCards, at) })
    return { simKey: c.simKey, packs: c.packs, p90: c.p90, points: c.points, sets: c.sets }
  }

  it('every cached cost equals a fresh simulation (a primed cache never shows another number)', async () => {
    const at = new Date(summary.costsAt!)
    for (const deck of summary.decks.filter(d => d.buildList?.length)) {
      const fresh = await freshCost(deck.buildList!, summary.costTable!, at)
      const cached = summary.costCache![fresh.simKey]
      expect({ deck: deck.name, packs: cached?.packs, p90: cached?.p90 }).toEqual({ deck: deck.name, packs: fresh.packs, p90: fresh.p90 })
    }
  }, 60_000)

  it("the deck list's order never changes the cost", async () => {
    const at = new Date(summary.costsAt!)
    for (const deck of summary.decks.filter(d => d.buildList && d.buildList.length > 1).slice(0, 25)) {
      const list = deck.buildList!
      const reordered = [...list.slice(1), list[0]].reverse()
      expect(await freshCost(reordered, summary.costTable!, at)).toEqual(await freshCost(list, summary.costTable!, at))
    }
  }, 60_000)
})

describe('weeks of free daily packs', () => {
  it('packs ÷ 14', () => {
    expect(packsToWeeks(190)).toBeCloseTo(13.57, 2)
    expect(formatFreeTime(190)).toBe('about 14 weeks of free daily packs')
  })

  it('F2P tag is weeks rounded, plus the best pack', () => {
    expect(formatF2pTag(190, 'Shining Revelry')).toBe('F2P: about 14 weeks · Best pack — Shining Revelry')
    expect(formatF2pTag(14, 'A')).toBe('F2P: about 1 week · Best pack — A')
    expect(formatF2pTag(6, 'A')).toBe('F2P: under a week · Best pack — A')
    expect(formatF2pTag(0, 'A')).toBe('F2P: no packs needed')
    expect(formatF2pTag(Infinity, null)).toBe('F2P: —')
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

  it('the shipped list: current missions and the shop are live on Dec 16 2026, past gifts are not', () => {
    const checked = new Date('2026-12-16T12:00:00Z')
    expect(FREE_CARDS.checked).toBe('2026-12-16')
    const live = liveFreeCards(FREE_CARDS.freeCards, checked)
    expect(new Set(live.map(l => l.sourceType))).toEqual(new Set(['mission', 'shop']))
    expect(live.filter(l => l.sourceType === 'mission').map(l => l.name).sort()).toEqual(['Rare Candy', 'Red', 'Rocky Helmet', 'Sabrina', 'Starting Plains'])
    expect(live.filter(l => l.sourceType === 'mission').every(l => l.quantity === 1)).toBe(true)
    expect(FREE_CARDS.freeCards.filter(l => l.sourceType === 'elite_gift').every(l => !isLive(l, checked))).toBe(true)
    // Ids in the card DB format (Promo-A isn't in the DB; matched by Trainer name).
    for (const f of FREE_CARDS.freeCards) expect(f.id).toMatch(/^(P-A|[A-C]\d[a-z]?)-\d{3}$/)
  })
})

describe('rentals', () => {
  const rentals = FREE_CARDS.rentals as RentalEntry[]
  const pikachuDeck = [{ name: 'Pikachu ex', imageSet: 'C1', imageNum: 43 }]
  const lugiaDeck = [{ name: 'Lugia ex', imageSet: 'C2', imageNum: 1 }]

  it('Dual Fusion rentals are live from Oct 30 00:00 UTC until Dec 16 01:00 UTC', () => {
    expect(rentalForDeck(pikachuDeck, liveRentals(rentals, new Date('2026-10-29T23:59:59Z')))).toBeNull()
    expect(rentalForDeck(pikachuDeck, liveRentals(rentals, new Date('2026-10-30T00:00:00Z')))?.deck).toBe('Pikachu ex Deck')
    for (const r of rentals.filter(r => r.set === 'C1')) expect([r.start, r.end]).toEqual(['2026-10-30T00:00:00Z', '2026-12-16T01:00:00Z'])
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

describe('deck list wording', () => {
  const line = (over: Partial<Parameters<typeof yourPacks>[0]>) => yourPacks({ packs: 0, notInPacks: [], rows: [], ...over })

  it('says what a tracked collection is missing', () => {
    expect(line({})).toEqual({ hasAll: true, text: 'You probably have all the cards' })
    expect(line({ packs: 1 })?.text).toBe('You might need to open 1 pack to get all the cards')
    expect(line({ packs: 143 })).toEqual({ hasAll: false, text: 'You might need to open 145 packs to get all the cards' })
    expect(line({ packs: Infinity })).toBeNull()
  })

  it('tells a card you have from one that is only free from a mission', () => {
    const free = [entry({}), SHOP_BALL]
    const deck: [string, number][] = [['A3-144', 1], ['A2b-111', 2]]
    const cost = (owned: string[]) => deckCost(deck, TABLE, { free, owned: new Set(owned) })
    // Rare Candy is one mission copy; the Poké Ball is a shop card.
    expect(cost(['B1-073']).packs).toBe(0)
    expect(yourPacks(cost(['B1-073']))).toEqual({ hasAll: false, text: 'No packs needed: the missing cards are free from missions' })
    expect(yourPacks(cost(['A3-144']))?.hasAll).toBe(true)
  })

  it('makes no claim for a deck with a card in no booster', () => {
    expect(yourPacks(deckCost([["name:Serena's Choice", 1]], TABLE, { owned: new Set(['A3-144']) }))).toBeNull()
  })
})

describe('metaDecks title and description', () => {
  const summary = JSON.parse(readFileSync(new URL('../../public/meta-decks-summary.json', import.meta.url), 'utf8')) as MetaDeckSummary

  it('fills the snapshot month into the title and stays at 63 characters', () => {
    const title = metaDecksTitle(summary.fetchedAt)
    expect(title).toMatch(/^Pokémon TCG Pocket Meta Decks \([A-Z][a-z]{2} \d{4}\): Best Decks & F2P Cost$/)
    expect(title.length).toBe(63)
    expect(metaDecksTitle(undefined)).toBe('Pokémon TCG Pocket Meta Decks: Best Decks & F2P Cost')
    expect(metaDecksTitle(undefined).length).toBeLessThanOrEqual(65)
    expect(metaDecksMeta(summary, NOW).title).toBe(title)
  })

  it('uses Marketing\'s static description: current meta first, F2P cost second, ≤ 160 chars', () => {
    const d = metaDecksMeta(summary, NOW).description
    expect(d).toBe('The current Pokémon TCG Pocket meta: decks ranked by luck-adjusted win rate, plus play share from Limitless and what each deck costs a free player to build.')
    expect(d.length).toBeLessThanOrEqual(DESCRIPTION_MAX)
    expect(d.toLowerCase()).toContain('meta')
    expect(d.toLowerCase()).toContain('limitless')
    expect(d.toLowerCase()).toMatch(/cost|build/)
  })

  it('sorts strongest by strength, most played by play share, cheapest by packs', () => {
    const decks = [
      { name: 'High win, rare', playShare: 0.01, winRate: 0.6, strength: 0.52 },
      { name: 'Popular', playShare: 0.1, winRate: 0.5, strength: 0.49 },
      { name: 'Also popular, better win', playShare: 0.1, winRate: 0.55, strength: 0.54 },
    ]
    expect(sortMetaDecks(decks, 'strength').map(d => d.name)).toEqual([
      'Also popular, better win', 'High win, rare', 'Popular',
    ])
    expect(sortMetaDecks(decks, 'played').map(d => d.name)).toEqual([
      'Also popular, better win', 'Popular', 'High win, rare',
    ])
    const packs: Record<string, number> = { 'High win, rare': 50, Popular: 200, 'Also popular, better win': 200 }
    expect(sortMetaDecks(decks, 'cost', d => packs[d.name]).map(d => d.name)).toEqual([
      'High win, rare', 'Also popular, better win', 'Popular',
    ])
  })

  it('falls back to raw win rate for snapshots without strength', () => {
    const decks = [
      { name: 'Lower', playShare: 0.2, winRate: 0.45 },
      { name: 'Higher', playShare: 0.1, winRate: 0.55 },
    ]
    expect(sortMetaDecks(decks, 'strength').map(d => d.name)).toEqual(['Higher', 'Lower'])
  })

})
