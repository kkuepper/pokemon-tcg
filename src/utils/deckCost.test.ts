import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import {
  deckCost,
  formatUntil,
  freeCardLines,
  isLive,
  liveFreeCards,
  liveRentals,
  rentalForDeck,
  type CostTable,
  type FreeCardEntry,
  type RentalEntry,
} from './deckCost'
import { packsAcrossBoosters, packsToCollect, packsToComplete } from './odds'
import { PACK_POINT_COST } from './packPoints'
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

describe('odds: copies and several boosters', () => {
  it('packsToCollect with one copy each equals packsToComplete', () => {
    const rates = [0.04, 0.0166, 0.06]
    expect(packsToCollect(rates.map(rate => ({ rate, copies: 1 })), 0.5)).toBe(packsToComplete(rates, 0.5))
  })

  it('two copies need more packs than one', () => {
    expect(packsToCollect([{ rate: 0.0166, copies: 2 }], 0.5)).toBeGreaterThan(packsToCollect([{ rate: 0.0166, copies: 1 }], 0.5))
    // Median of the 2nd success of p=1/60: ~100 packs.
    expect(packsToCollect([{ rate: 1 / 60, copies: 2 }], 0.5)).toBe(101)
  })

  it('one booster across groups is the single-booster answer; two boosters need more than either alone', () => {
    const a = [{ rate: 0.0166, copies: 2 }]
    const b = [{ rate: 0.04, copies: 1 }]
    expect(packsAcrossBoosters([a, []], 0.5)).toEqual([packsToCollect(a, 0.5), 0])
    const [na, nb] = packsAcrossBoosters([a, b], 0.5)
    expect(na).toBeGreaterThanOrEqual(packsToCollect(a, 0.5))
    expect(nb).toBeGreaterThanOrEqual(packsToCollect(b, 0.5))
    // The split reaches the joint target and is tight: one pack fewer anywhere misses it.
    const p = (n: number, rate: number, k: number) => 1 - Array.from({ length: k }, (_, j) => {
      let c = 1
      for (let i = 0; i < j; i++) c = (c * (n - i)) / (i + 1)
      return c * rate ** j * (1 - rate) ** (n - j)
    }).reduce((s, v) => s + v, 0)
    expect(p(na, 0.0166, 2) * p(nb, 0.04, 1)).toBeGreaterThanOrEqual(0.5)
    expect(p(na - 1, 0.0166, 2) * p(nb, 0.04, 1)).toBeLessThan(0.5)
    expect(p(na, 0.0166, 2) * p(nb - 1, 0.04, 1)).toBeLessThan(0.5)
  })
})

describe('deckCost', () => {
  const live = [entry({})]

  it('raw cost prices every copy from packs, with pack points as the alternative', () => {
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    expect(cost.freeCopies).toBe(0)
    expect(cost.points).toBe(2 * PACK_POINT_COST.RR + 2 * PACK_POINT_COST.U)
    expect(cost.packs).toBe(packsAcrossBoosters([[{ rate: 0.0166, copies: 2 }], [{ rate: 0.04, copies: 2 }]], 0.5).reduce((a, b) => a + b))
    expect(cost.bestPack?.label).toBe('Mega Rising — Mega Gyarados')
  })

  it('subtracts a partial free quantity: 2 Rare Candy, 1 free from missions → 1 to pull', () => {
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE, { free: live })
    const candy = cost.rows.find(r => r.key === 'A3-144')!
    expect(candy).toMatchObject({ copies: 2, free: 1, need: 1 })
    expect(cost.freeCopies).toBe(1)
    expect(cost.points).toBe(2 * PACK_POINT_COST.RR + PACK_POINT_COST.U)
    const raw = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE)
    expect(cost.packs).toBeLessThan(raw.packs)
    expect(freeCardLines(cost)).toEqual([{ name: 'Rare Candy', copies: 1, source: 'Solo battle missions', until: 'Jan 27', url: MISSION_URL }])
  })

  it('never frees more copies than the deck runs, and adds up two sources', () => {
    const two = [entry({}), entry({ source: 'Other event', quantity: 2 })]
    expect(deckCost([['A3-144', 2]], TABLE, { free: two }).rows[0]).toMatchObject({ free: 2, need: 0 })
  })

  it('Trainers match free entries by name in any printing; Pokémon only by id', () => {
    const shop = entry({ id: 'P-A-005', name: 'Poké Ball', quantity: null, sourceType: 'shop', source: 'Shop (2 Shop Tickets)', start: null, end: null })
    expect(deckCost([['A2b-111', 2]], TABLE, { free: [shop] }).rows[0]).toMatchObject({ free: 2, need: 0 })
    const otherFroakie = entry({ id: 'A1-087', name: 'Froakie', quantity: 2 })
    expect(deckCost([['B1-071', 2]], TABLE, { free: [otherFroakie] }).rows[0].free).toBe(0)
  })

  it('a fully free deck costs 0 packs and 0 points, with no best pack', () => {
    const free = [entry({ quantity: 2 }), entry({ id: 'B1-073', name: 'Greninja ex', quantity: 2 })]
    const cost = deckCost([['B1-073', 2], ['A3-144', 2]], TABLE, { free })
    expect(cost).toMatchObject({ packs: 0, points: 0, bestPack: null, freeCopies: 4 })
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

  it('cards in no booster are listed, not priced', () => {
    const cost = deckCost([["name:Serena's Choice", 1], ['A3-144', 1]], TABLE)
    expect(cost.notInPacks.map(r => r.name)).toEqual(["Serena's Choice"])
    expect(cost.points).toBe(PACK_POINT_COST.U)
    expect(isFinite(cost.packs)).toBe(true)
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
