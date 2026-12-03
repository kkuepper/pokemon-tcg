import { describe, expect, it } from 'vitest'
import { readFileSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import {
  buildPackRates,
  defaultSetCode,
  isStandardSet,
  mergePullRates,
  normalizeSlots,
  rarityLevelSlot,
} from './packRates.js'
import { ESTIMATED_PULL_RATES } from './estimatedPullRates.js'
import { FIXTURE_PULL_RATES, FIXTURE_SETS } from './fixtures/pullRates.fixture.js'
import { buildCardEntries } from './buildCardDb.js'
import { isStandardSet as appIsStandardSet } from '../src/utils/packRateTable.ts'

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

// Exact numbers: fixtures (fixtures/pullRates.fixture.js) plus the repo's own
// estimated B4b table, so these hold whatever database version is installed.
describe('buildPackRates on fixtures', () => {
  const merged = mergePullRates(FIXTURE_PULL_RATES, { B4b: ESTIMATED_PULL_RATES.B4b })
  const built = buildPackRates(merged.pullRates, FIXTURE_SETS, { estimatedSets: merged.estimatedSets })
  const { sets, defaultSet } = built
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
    expect(bySet.A1).toMatchObject({ estimated: false, name: 'Genetic Apex', boosters: ['Charizard', 'Mewtwo', 'Pikachu'] })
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

  it('B4b-style estimate: flagged, SRex sub-pool folded into SR, +1 pack adds a 5th SSR card', () => {
    expect(bySet.B4b.estimated).toBe(true)
    const regular = pack('B4b', 'Regular Pack')
    expect(regular.slots[2].SR).toBe(2.125) // SRex 1.5 + SR 0.625
    expect(regular.slots[3]).toEqual({ RR: 99.363, SR: 0.375, IM: 0.222, UR: 0.04 })
    expect(pack('B4b', 'Regular Pack +1').slots[4]).toEqual({ SSR: 100 })
    expect(pack('B4b', 'Rare Pack').slots[3]).toEqual({ SR: 80, IM: 6.667, UR: 13.333 })
  })

  it('newest first; the default skips a newer estimated set', () => {
    expect(sets.map(s => s.code)).toEqual(['B4b', 'B2b', 'B2a', 'A4b', 'A1'])
    expect(defaultSet).toBe('B2b')
    expect(defaultSetCode([{ code: 'X', estimated: true }])).toBe('X')
    expect(defaultSetCode([])).toBeNull()
  })

  it('isStandardSet is one shared implementation for the build and the app', () => {
    expect(isStandardSet).toBe(appIsStandardSet)
  })

  it('isStandardSet: 5 cards with commons in 1-3; Deluxe is not', () => {
    expect(isStandardSet(bySet.A1)).toBe(true)
    expect(isStandardSet(bySet.B2a)).toBe(true)
    expect(isStandardSet(bySet.A4b)).toBe(false)
    expect(isStandardSet(bySet.B4b)).toBe(false)
  })

  it('upstream wins over an estimate; a newest official Deluxe set is not the default', () => {
    // As in database 2.14.0: B4b (Deluxe) gets official rates and is the newest set.
    const m = mergePullRates({ ...FIXTURE_PULL_RATES, B4b: FIXTURE_PULL_RATES.A4b }, { B4b: ESTIMATED_PULL_RATES.B4b })
    const r = buildPackRates(m.pullRates, FIXTURE_SETS, { estimatedSets: m.estimatedSets })
    expect(r.sets[0]).toMatchObject({ code: 'B4b', estimated: false })
    expect(r.defaultSet).toBe('B2b')
    // only Deluxe sets published: fall back to the newest non-estimated one
    expect(defaultSetCode(r.sets.filter(s => !isStandardSet(s)))).toBe('B4b')
  })

  it('only includes requested sets', () => {
    const only = buildPackRates(merged.pullRates, FIXTURE_SETS, { setCodes: ['A1'] })
    expect(only.sets.map(s => s.code)).toEqual(['A1'])
    expect(only.defaultSet).toBe('A1')
  })

  it('matches the golden file the TS table tests use (fixtures/packRates.golden.json)', () => {
    const path = new URL('./fixtures/packRates.golden.json', import.meta.url)
    if (process.env.UPDATE_GOLDEN) writeFileSync(path, JSON.stringify(built, null, 1) + '\n')
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(built)
  })
})

// Invariants only: these must hold for any installed database version.
describe('buildPackRates on the installed upstream data', () => {
  const merged = mergePullRates(upstream, ESTIMATED_PULL_RATES)
  const { sets, defaultSet } = buildPackRates(merged.pullRates, setsData, { estimatedSets: merged.estimatedSets })

  it('a set is estimated exactly when upstream has no rates for it', () => {
    expect(sets.length).toBeGreaterThan(0)
    for (const set of sets) expect(set.estimated, set.code).toBe(!upstream[set.code])
  })

  it('newest first (undated sets last)', () => {
    const dates = sets.map(s => s.releaseDate)
    const known = dates.filter(Boolean)
    expect([...known].sort().reverse()).toEqual(known)
    expect(dates.slice(known.length).every(d => d === null)).toBe(true)
  })

  // Which set is chosen is pinned by the fixture tests above (B2b); here only
  // what must hold for any data: it is a listed set with published rates.
  it('the default set is one of the listed sets and not estimated', () => {
    const chosen = sets.find(s => s.code === defaultSet)
    expect(chosen, defaultSet).toBeDefined()
    expect(chosen.estimated).toBe(false)
  })

  it('every pack type has 1..cards slots and each slot sums to ~100%', () => {
    for (const set of sets) {
      expect(set.packTypes[0].name).toBe('Regular Pack')
      for (const p of set.packTypes) {
        expect(p.slots.length, `${set.code} ${p.name}`).toBe(p.cards)
        for (const slot of p.slots) {
          const sum = Object.values(slot).reduce((a, b) => a + b, 0)
          expect(Math.abs(sum - 100), `${set.code} ${p.name}`).toBeLessThan(0.02)
        }
      }
    }
  })
})

describe('buildCardEntries slot breakdown after normalization', () => {
  it('0-based B2a: slot4Rate is the 4th card, slot5Rate the 5th', () => {
    const ar = { set: 'B2a', number: 94, name: 'Fuecoco', rarity: 'AR', image: 'x_00_.webp', packs: ['Paldean'] }
    const [entry] = buildCardEntries([ar], { B2a: FIXTURE_PULL_RATES.B2a }, FIXTURE_SETS)
    expect(entry.slot4Rate).toBeCloseTo(0.02572, 8)
    expect(entry.slot5Rate).toBeCloseTo(0.10286, 8)
    expect(entry.slotRates).toBeUndefined()
  })

  it('Deluxe A4b: lists the card-3 hit slot in slotRates', () => {
    const card = { set: 'A4b', number: 1, name: 'X', rarity: 'AR', image: 'x_00_.webp', packs: ['Deluxe'] }
    const [entry] = buildCardEntries([card], { A4b: FIXTURE_PULL_RATES.A4b }, FIXTURE_SETS)
    expect(entry.slotRates).toEqual({ 3: 0.12858 })
    expect(entry.slot4Rate).toBe(0)
  })

  it('estimated B4b-style set: an ex SR draws from the SRex sub-pool in card 3 and card 4', () => {
    const exSr = { set: 'B4b', number: 300, name: 'Mega Test ex', rarity: 'SR', image: 'x_00_.webp', packs: ['Deluxe Pack Mega'] }
    const trainerSr = { set: 'B4b', number: 301, name: 'Trainer', rarity: 'SR', image: 'x_00_.webp', packs: ['Deluxe Pack Mega'] }
    const [ex, trainer] = buildCardEntries([exSr, trainerSr], {}, FIXTURE_SETS)
    // pool of 1 each: SRex 1.5% in card 3, 0.375% in card 4; trainer SR 0.625% in card 3 only
    expect(ex.slotRates).toEqual({ 3: 0.015, 4: 0.00375 })
    expect(trainer.slotRates).toEqual({ 3: 0.00625 })
    expect(ex.ratesEstimated).toBe(true)
  })
})
