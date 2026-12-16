import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { buildCardEntries } from './buildCardDb.js'
import { ESTIMATED_PULL_RATES } from './estimatedPullRates.js'

function c1(number, name, rarity, packs) {
  const card = { set: 'C1', number, name, rarity, image: 'c.webp' }
  if (packs) card.packs = packs
  return card
}

const setsData = {
  series: [
    {
      code: 'C1',
      name: { en: 'Dual Fusion' },
      packs: ['Dual Fusion Mega Mewtwo X', 'Dual Fusion Pikachu'],
    },
    {
      code: 'A1',
      name: { en: 'Genetic Apex' },
      packs: ['Mewtwo', 'Pikachu'],
    },
  ],
}

// One immersive slot, same 0.222% / 0.889% totals the real C1 table uses.
const a1Rates = {
  'Regular Pack': {
    appearance_rate: 100,
    cards: 5,
    slots: {
      1: { C: 100 },
      2: { C: 100 },
      3: { C: 100 },
      4: { IM: 0.222 },
      5: { IM: 0.889 },
    },
  },
}

const cards = [
  c1(152, 'Sweet Honey', 'AR'),
  c1(183, 'Pikachu ex', 'IM'),
  c1(185, 'Mega Mewtwo X ex', 'IM'),
  c1(186, 'Umbreon', 'IM', ['Dual Fusion Mega Mewtwo X']),
  { set: 'A1', number: 4, name: 'Other', rarity: 'IM', image: 'a.webp', packs: ['Mewtwo'] },
  { set: 'A1', number: 283, name: 'Mew', rarity: 'IM', image: 'm.webp' },
]

function umbreon(entries) {
  return entries.find(c => c.id === 'C1-186')
}

describe('mission cards after C1 rates are no longer estimated', () => {
  it('keeps the three mission cards and Umbreon rates when upstream ships C1', () => {
    const estimated = buildCardEntries(cards, { A1: a1Rates }, setsData)
    const shipped = buildCardEntries(
      cards,
      { A1: a1Rates, C1: ESTIMATED_PULL_RATES.C1 },
      setsData,
    )

    for (const entries of [estimated, shipped]) {
      const mission = entries.filter(c => c.obtainable === 'mission')
      expect(mission.map(c => c.id).sort()).toEqual(['C1-152', 'C1-183', 'C1-185'])
      expect(mission.every(c => c.perPackRate === 0 && c.pack === '')).toBe(true)
    }

    const before = umbreon(estimated)
    const after = umbreon(shipped)
    expect(before.poolSize).toBe(1)
    expect(after.poolSize).toBe(1)
    expect(after.slot4Rate).toBe(before.slot4Rate)
    expect(after.slot5Rate).toBe(before.slot5Rate)
    expect(after.perPackRate).toBe(before.perPackRate)
    expect(after.slot4Rate).toBeCloseTo(0.00222, 8)
    expect(after.slot5Rate).toBeCloseTo(0.00889, 8)
    // Upstream table means the set is no longer flagged estimated.
    expect(before.ratesEstimated).toBe(true)
    expect(after.ratesEstimated).toBeUndefined()
  })

  it('still folds A1 Mew into the Genetic Apex packs', () => {
    const entries = buildCardEntries(
      cards,
      { A1: a1Rates, C1: ESTIMATED_PULL_RATES.C1 },
      setsData,
    )
    const mew = entries.filter(c => c.id === 'A1-283')
    expect(mew.map(c => c.pack).sort()).toEqual(['Mewtwo', 'Pikachu'])
    expect(mew.every(c => c.obtainable !== 'mission')).toBe(true)
    const other = entries.find(c => c.id === 'A1-004')
    // Mewtwo pack IM pool is Other + Mew. 0.222% / 2.
    expect(other.poolSize).toBe(2)
    expect(other.slot4Rate).toBeCloseTo(0.00111, 8)
  })
})

const PACK = 'Legend of the Silver Ocean'

function round8(n) {
  return Math.round(n * 1e8) / 1e8
}

// Rare-pack appearance is 0.05%. Five identical slots, so the stored
// contribution is 0.0005 * (1 - (1 - perSlot)^5). perSlot is the tier total
// divided by the pool — 3.571% per card on the Offering Rates screen.
function rareContrib(perSlotPct) {
  const p = perSlotPct / 100
  return round8(0.0005 * (1 - (1 - p) ** 5))
}

describe('C2 mission cards that ship with a packs array', () => {
  const setsData = {
    series: [{ code: 'C2', name: { en: 'Legend of the Silver Ocean' }, packs: [PACK] }],
  }

  it('keeps Silver Feather out of the AR pool even though upstream names the pack', () => {
    const feather = { set: 'C2', number: 99, name: 'Silver Feather', rarity: 'AR', image: 'f.webp', packs: [PACK] }
    const other = { set: 'C2', number: 90, name: 'Other', rarity: 'AR', image: 'o.webp', packs: [PACK] }
    const entries = buildCardEntries([feather, other], {}, setsData)
    const mission = entries.find(c => c.id === 'C2-099')
    const pullable = entries.find(c => c.id === 'C2-090')
    expect(feather.packs).toEqual([PACK])
    expect(mission).toMatchObject({
      obtainable: 'mission',
      pack: '',
      poolSize: 0,
      perPackRate: 0,
      slot4Rate: 0,
      slot5Rate: 0,
      rarity: 'AR',
    })
    expect(mission.ratesEstimated).toBeUndefined()
    // 10.286% / 1, not / 2. Including the mission card would halve this.
    expect(pullable.poolSize).toBe(1)
    expect(pullable.slot5Rate).toBeCloseTo(0.10286, 8)
    expect(pullable.obtainable).toBeUndefined()
  })
})

describe('C2 per-card rates from the Offering Rates screen', () => {
  const DB = resolve('node_modules/pokemon-tcg-pocket-database/dist')
  const c2Cards = JSON.parse(readFileSync(resolve(DB, 'cards.min.json'), 'utf8')).filter(c => c.set === 'C2')
  const setsData = JSON.parse(readFileSync(resolve(DB, 'sets.json'), 'utf8'))

  function build(pullRates) {
    return buildCardEntries(c2Cards, pullRates, setsData)
  }

  // Screen truncates to 3 decimals, so 3.5714 and 3.5715 both read 3.571.
  function shown(pct) {
    return Math.trunc(pct * 1000) / 1000
  }

  it('slot-5 rates and the 3.571% rare-pack share, with the two mission cards out of the pools', () => {
    for (const id of ['C2-099', 'C2-116']) {
      const src = c2Cards.find(c => `${c.set}-${String(c.number).padStart(3, '0')}` === id)
      expect(src.packs, id).toEqual([PACK])
    }

    const estimated = build({})
    const shipped = build({ C2: ESTIMATED_PULL_RATES.C2 })

    for (const entries of [estimated, shipped]) {
      expect(entries).toHaveLength(132)
      const mission = entries.filter(c => c.obtainable === 'mission')
      expect(mission.map(c => c.id).sort()).toEqual(['C2-099', 'C2-116'])
      expect(mission.every(c => c.poolSize === 0 && c.perPackRate === 0 && c.pack === '')).toBe(true)
      expect(entries.find(c => c.id === 'C2-099')).toMatchObject({ name: 'Silver Feather', rarity: 'AR' })
      expect(entries.find(c => c.id === 'C2-116')).toMatchObject({ name: 'Lugia ex', rarity: 'IM' })

      const ar = entries.filter(c => c.rarity === 'AR')
      expect(ar.filter(c => c.obtainable !== 'mission')).toHaveLength(10)
      expect(ar.find(c => c.obtainable !== 'mission').poolSize).toBe(10)
      // 10.286 / 10 = 1.0286%. Dividing by all 11 AR would be 0.935%.
      expect(ar.find(c => c.obtainable !== 'mission').slot5Rate).toBeCloseTo(0.010286, 8)
      expect(ar.find(c => c.obtainable !== 'mission').slot5Rate * 100).toBeCloseTo(1.0286, 4)

      const raichu = entries.find(c => c.id === 'C2-115')
      expect(raichu).toMatchObject({ name: 'Alolan Raichu', rarity: 'IM', poolSize: 1 })
      expect(raichu.slot5Rate).toBeCloseTo(0.00889, 8)
      expect(raichu.slot5Rate * 100).toBeCloseTo(0.889, 3)

      const crowns = entries.filter(c => c.rarity === 'UR')
      expect(crowns).toHaveLength(2)
      expect(crowns.every(c => c.poolSize === 2)).toBe(true)
      expect(crowns[0].slot5Rate).toBeCloseTo(0.0008, 8)
      expect(crowns[0].slot5Rate * 100).toBeCloseTo(0.08, 4)

      const uncommons = entries.filter(c => c.rarity === 'U')
      expect(uncommons).toHaveLength(28)
      expect(uncommons.every(c => c.poolSize === 28)).toBe(true)
      expect(uncommons[0].slot5Rate).toBe(round8(59.998 / 28 / 100))
      expect(uncommons[0].slot5Rate * 100).toBeCloseTo(2.14279, 5)

      const sr = entries.find(c => c.rarity === 'SR')
      const shares = [
        [ar.find(c => c.obtainable !== 'mission'), 35.714 / 10],
        [raichu, 3.571 / 1],
        [crowns[0], 7.143 / 2],
        [sr, 53.571 / 15],
      ]
      for (const [card, perSlot] of shares) {
        expect(shown(perSlot), card.id).toBe(3.571)
        expect(card.rarePackContrib).toBe(rareContrib(perSlot))
      }
    }

    expect(estimated.filter(c => c.ratesEstimated)).toHaveLength(130)
    expect(shipped.every(c => c.ratesEstimated === undefined)).toBe(true)
    const arEstimated = estimated.find(c => c.rarity === 'AR' && c.obtainable !== 'mission')
    const arShipped = shipped.find(c => c.id === arEstimated.id)
    expect(arShipped.poolSize).toBe(arEstimated.poolSize)
    expect(arShipped.slot5Rate).toBe(arEstimated.slot5Rate)
    expect(arShipped.rarePackContrib).toBe(arEstimated.rarePackContrib)
  })
})
