import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  buildPackRates,
  defaultSetCode,
  mergePullRates,
  normalizeSlots,
  rarityLevelSlot,
} from './packRates.js'
import { ESTIMATED_PULL_RATES } from './estimatedPullRates.js'
import { buildCardEntries } from './buildCardDb.js'

const DB = resolve('node_modules/pokemon-tcg-pocket-database/dist')
const upstream = JSON.parse(readFileSync(resolve(DB, 'pullRates.json'), 'utf8'))
const setsData = JSON.parse(readFileSync(resolve(DB, 'sets.json'), 'utf8'))

const STANDARD_4 = { UR: 0.04, IM: 0.222, SR: 0.5, AR: 2.572, RR: 1.667, R: 5, U: 89.999 }
const STANDARD_5 = { UR: 0.16, IM: 0.889, SR: 2, AR: 10.286, RR: 6.667, R: 20, U: 59.998 }

describe('normalizeSlots', () => {
  it('keeps 1-based keys', () => {
    expect(normalizeSlots({ 1: { C: 100 }, 2: { U: 100 } })).toEqual({ 1: { C: 100 }, 2: { U: 100 } })
  })

  it('shifts 0-based keys so slot 4 is the 4th card', () => {
    const out = normalizeSlots({ 0: { C: 100 }, 1: { C: 100 }, 2: { C: 100 }, 3: STANDARD_4, 4: STANDARD_5 })
    expect(Object.keys(out)).toEqual(['1', '2', '3', '4', '5'])
    expect(out['4']).toEqual(STANDARD_4)
    expect(out['5']).toEqual(STANDARD_5)
  })

  it('sorts numerically, not lexically', () => {
    const slots = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [String(i), { C: i }]))
    expect(Object.keys(normalizeSlots(slots))).toEqual(Array.from({ length: 11 }, (_, i) => String(i + 1)))
    expect(normalizeSlots(slots)['11']).toEqual({ C: 10 })
  })

  it('rejects gaps and other starts', () => {
    expect(() => normalizeSlots({ 1: {}, 3: {} })).toThrow(/contiguous/)
    expect(() => normalizeSlots({ 2: {}, 3: {} })).toThrow(/contiguous/)
    expect(() => normalizeSlots({ a: {} })).toThrow(/non-numeric/)
  })

  it('does not mutate the input', () => {
    const input = { 0: { C: 100 } }
    normalizeSlots(input)
    expect(input).toEqual({ 0: { C: 100 } })
  })
})

describe('rarityLevelSlot', () => {
  it('folds the SRex sub-pool into SR and orders keys', () => {
    expect(rarityLevelSlot({ UR: 0.04, IM: 0.222, SRex: 0.375, RR: 99.363 })).toEqual({ RR: 99.363, SR: 0.375, IM: 0.222, UR: 0.04 })
    expect(rarityLevelSlot({ SRex: 1.5, SR: 0.625 })).toEqual({ SR: 2.125 })
  })

  it('throws on a pool key it does not know', () => {
    expect(() => rarityLevelSlot({ XYZ: 1 })).toThrow(/unknown pool key/)
  })
})

describe('mergePullRates', () => {
  it('prefers upstream and marks only the gaps as estimated', () => {
    const { pullRates, estimatedSets } = mergePullRates(
      { A1: upstream.A1 },
      { A1: { 'Regular Pack': { slots: { 1: { C: 1 } } } }, Z9: { 'Regular Pack': { slots: { 0: { C: 100 } } } } },
    )
    expect(pullRates.A1['Regular Pack'].slots['4']).toEqual(upstream.A1['Regular Pack'].slots['4'])
    expect(pullRates.Z9['Regular Pack'].slots).toEqual({ 1: { C: 100 } })
    expect([...estimatedSets]).toEqual(['Z9'])
  })
})

describe('buildPackRates on the installed upstream data', () => {
  const merged = mergePullRates(upstream, ESTIMATED_PULL_RATES)
  const { sets, defaultSet } = buildPackRates(merged.pullRates, setsData, { estimatedSets: merged.estimatedSets })
  const bySet = Object.fromEntries(sets.map(s => [s.code, s]))
  const pack = (code, name) => bySet[code].packTypes.find(p => p.name === name)

  it('A1 (1-based): commons in cards 1-3, the official slot 4 / slot 5 table, 0.05% rare pack', () => {
    const regular = pack('A1', 'Regular Pack')
    expect(regular.appearanceRate).toBe(99.95)
    expect(regular.slots.slice(0, 3)).toEqual([{ C: 100 }, { C: 100 }, { C: 100 }])
    expect(regular.slots[3]).toEqual({ U: 90, R: 5, RR: 1.666, AR: 2.572, SR: 0.5, IM: 0.222, UR: 0.04 })
    expect(regular.slots[4].UR).toBe(0.16)
    expect(pack('A1', 'Rare Pack').appearanceRate).toBe(0.05)
    expect(bySet.A1.packTypes.map(p => p.name)).toEqual(['Regular Pack', 'Rare Pack'])
    expect(bySet.A1.estimated).toBe(false)
    expect(bySet.A1.name).toBe('Genetic Apex')
  })

  it('B2a (0-based upstream): card 4 and card 5 land in the right columns, +1 adds a 6th shiny card', () => {
    const regular = pack('B2a', 'Regular Pack')
    expect(regular.slots).toHaveLength(5)
    expect(regular.slots[0]).toEqual({ C: 100 })
    expect(regular.slots[3].U).toBe(89.999)
    expect(regular.slots[4].U).toBe(59.998)
    const plus1 = pack('B2a', 'Regular Pack +1')
    expect(plus1.appearanceRate).toBe(5.238)
    expect(plus1.slots).toHaveLength(6)
    expect(plus1.slots[5]).toEqual({ S: 68.18, SSR: 31.82 })
  })

  it('B2b (0-based) keeps its Themed Rare Pack', () => {
    expect(bySet.B2b.packTypes.map(p => p.name)).toEqual(['Regular Pack', 'Regular Pack +1', 'Rare Pack', 'Themed Rare Pack'])
    expect(pack('B2b', 'Themed Rare Pack')).toMatchObject({ appearanceRate: 0.005, cards: 5 })
    expect(pack('B2b', 'Regular Pack +1').slots[5]).toEqual({ IM: 6.4, S: 68.18, SSR: 25.42 })
  })

  it('A4b Deluxe: 4-card regular pack with foil pools in card 3', () => {
    const regular = pack('A4b', 'Regular Pack')
    expect(regular.cards).toBe(4)
    expect(regular.slots[1]).toEqual({ C: 17.73, U: 82.27 })
    expect(Object.keys(regular.slots[2])).toEqual(['CF', 'UF', 'R', 'RF', 'AR', 'SR', 'IM', 'SSR', 'UR'])
    expect(regular.slots[3]).toEqual({ RR: 100 })
  })

  it('B4b (estimated): flagged, SRex folded into SR, +1 pack adds a 5th SSR card', () => {
    expect(bySet.B4b.estimated).toBe(true)
    const regular = pack('B4b', 'Regular Pack')
    expect(regular.slots[2].SR).toBe(2.125)
    expect(regular.slots[3]).toEqual({ RR: 99.363, SR: 0.375, IM: 0.222, UR: 0.04 })
    expect(pack('B4b', 'Regular Pack +1').slots[4]).toEqual({ SSR: 100 })
    expect(pack('B4b', 'Rare Pack').slots[3]).toEqual({ SR: 80, IM: 6.667, UR: 13.333 })
  })

  it('lists newest first and defaults to the newest set with published rates', () => {
    // Sets without a sets.json entry (C1's estimate, no cards yet) have no date and go last.
    const dates = sets.map(s => s.releaseDate)
    const known = dates.filter(Boolean)
    expect([...known].sort().reverse()).toEqual(known)
    expect(dates.slice(known.length).every(d => d === null)).toBe(true)
    expect(sets[0].estimated).toBe(true) // B4b is newer but estimated
    expect(defaultSet).toBe(sets.find(s => !s.estimated).code)
    expect(defaultSetCode([{ code: 'X', estimated: true }])).toBe('X')
    expect(defaultSetCode([])).toBeNull()
  })

  it('every regular-pack slot sums to ~100%', () => {
    for (const set of sets) {
      for (const p of set.packTypes) {
        for (const slot of p.slots) {
          const sum = Object.values(slot).reduce((a, b) => a + b, 0)
          expect(Math.abs(sum - 100), `${set.code} ${p.name}`).toBeLessThan(0.02)
        }
      }
    }
  })

  it('only includes requested sets', () => {
    const only = buildPackRates(merged.pullRates, setsData, { setCodes: ['A1'] })
    expect(only.sets.map(s => s.code)).toEqual(['A1'])
    expect(only.defaultSet).toBe('A1')
  })
})

describe('buildCardEntries slot breakdown after normalization', () => {
  const sets = { B: [{ code: 'B2a', name: { en: 'Paldean Wonders' }, packs: ['Paldean'] }] }
  const ar = { set: 'B2a', number: 94, name: 'Fuecoco', rarity: 'AR', image: 'x_00_.webp', packs: ['Paldean'] }

  it('0-based B2a: slot4Rate is the 4th card, slot5Rate the 5th', () => {
    const [entry] = buildCardEntries([ar], { B2a: upstream.B2a }, sets)
    expect(entry.slot4Rate).toBeCloseTo(0.02572, 8)
    expect(entry.slot5Rate).toBeCloseTo(0.10286, 8)
    expect(entry.slotRates).toBeUndefined()
  })

  it('Deluxe A4b: lists the card-3 hit slot in slotRates', () => {
    const deluxe = { A: [{ code: 'A4b', name: { en: 'Deluxe Pack: ex' }, packs: ['Deluxe'] }] }
    const card = { set: 'A4b', number: 1, name: 'X', rarity: 'AR', image: 'x_00_.webp', packs: ['Deluxe'] }
    const [entry] = buildCardEntries([card], { A4b: upstream.A4b }, deluxe)
    expect(entry.slotRates).toEqual({ 3: 0.12858 })
    expect(entry.slot4Rate).toBe(0)
  })
})
