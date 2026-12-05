import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { buildCostData, buildMetaDeckSummary, cardFingerprints, coreList, loadFingerprints } from './metaDeckSummary.js'
import { precomputeCosts } from '../src/utils/metaDecksMeta'

const cards = [
  { id: 'B1-073', name: 'Greninja ex', set: 'B1' },
  { id: 'B1-073', name: 'Greninja ex', set: 'B1', pack: 'other' },
]
const payload = {
  game: 'POCKET', fetchedAt: '2026-10-31T00:23:37.240Z', tournamentCount: 19, sampleWindowDays: 7,
  totalDeckEntries: 1222, docs: 'https://docs', error: undefined,
  decks: [{
    id: 'g', name: 'Greninja ex Suicune ex', icons: ['greninja'], winRate: 0.62, playShare: 0.0057, games: 45,
    deckEntries: 7, consistencyScore: 80, brickRiskScore: 10, consistencySample: 7, meetsSampleGate: true,
    wins: 28, losses: 17, ties: 0, matchups: { hasData: true, favorable: [], unfavorable: [] },
    otherCards: [{ name: 'Frogadier', category: 'pokemon', listRate: 1, avgCount: 2 }],
    highlightCards: [
      { name: 'Greninja ex', cardId: 'B1-073', imageSet: 'B1', imageNum: 73 },
      { name: 'Promo Pika', cardId: 'P-A-001', imageSet: 'P-A', imageNum: 1 },
      { name: 'No image' },
      { name: 'Fourth', cardId: 'B1-073' },
    ],
  }],
}

describe('buildMetaDeckSummary', () => {
  const summary = buildMetaDeckSummary(payload, cards)

  it('keeps the list fields and drops the expanded-view data', () => {
    expect(summary).toMatchObject({ game: 'POCKET', tournamentCount: 19, sampleWindowDays: 7, totalDeckEntries: 1222 })
    expect('docs' in summary).toBe(false)
    const [deck] = summary.decks
    expect(deck).toMatchObject({ id: 'g', name: 'Greninja ex Suicune ex', winRate: 0.62, playShare: 0.0057, games: 45, meetsSampleGate: true })
    for (const key of ['otherCards', 'matchups', 'icons', 'wins']) expect(key in deck).toBe(false)
  })

  it('links key cards that have an odds page, at most three', () => {
    expect(summary.decks[0].highlightCards).toEqual([
      { name: 'Greninja ex', imageSet: 'B1', imageNum: 73, path: '/greninja-ex-b1-073' },
      { name: 'Promo Pika', imageSet: 'P-A', imageNum: 1 },
      { name: 'No image' },
    ])
  })

  it('the committed summary matches public/meta-decks.json and cards.json', () => {
    const full = JSON.parse(readFileSync(new URL('../public/meta-decks.json', import.meta.url), 'utf8'))
    const realCards = JSON.parse(readFileSync(new URL('../public/cards.json', import.meta.url), 'utf8'))
    const committed = JSON.parse(readFileSync(new URL('../public/meta-decks-summary.json', import.meta.url), 'utf8'))
    // Same "now" as the build that wrote it, so the same free cards are live in the cost cache.
    const costs = { precompute: precomputeCosts, now: new Date(committed.costsAt) }
    expect(committed).toEqual(buildMetaDeckSummary(full, realCards, loadFingerprints(new URL('..', import.meta.url).pathname), costs))
  }, 30_000) // re-simulates every deck's cost: ~4 s alone, more next to the rest of the suite

  it('caches the free-card cost of every deck, keyed by simulation', () => {
    const committed = JSON.parse(readFileSync(new URL('../public/meta-decks-summary.json', import.meta.url), 'utf8'))
    const entries = Object.values(committed.costCache)
    // Decks with the same build list share an entry.
    expect(entries.length).toBeGreaterThan(committed.decks.length / 2)
    expect(entries.length).toBeLessThanOrEqual(committed.decks.filter((d) => d.buildList?.length).length)
    for (const e of entries) {
      expect(e.p90).toBeGreaterThanOrEqual(e.packs)
      for (const s of e.sets) expect(s.points).toBeLessThanOrEqual(s.value)
    }
  })
})

describe('deck cost data', () => {
  const deck = {
    highlightCards: [{ name: 'Greninja ex', cardId: 'B1-073' }], // no counts: 2 copies assumed
    otherCards: [
      { name: 'Froakie', category: 'pokemon', listRate: 0.6, avgCount: 2, cardId: 'B4b-283' },
      { name: 'Froakie', category: 'pokemon', listRate: 0.4, avgCount: 2, cardId: 'B1-071' },
      { name: 'Rare Candy', category: 'trainer', listRate: 1, avgCount: 1.2, cardId: 'A3-144' },
      { name: "Professor's Research", category: 'trainer', listRate: 1, avgCount: 2 },
      { name: 'Giant Cape', category: 'trainer', listRate: 0.4, avgCount: 1, cardId: 'A2-147' },
    ],
  }
  const cards = [
    { id: 'B1-073', name: 'Greninja ex', set: 'B1', setName: 'Mega Rising', pack: 'Mega Gyarados', rarity: 'RR', perPackRate: 0.0166 },
    { id: 'B1-071', name: 'Froakie', set: 'B1', setName: 'Mega Rising', pack: 'Mega Gyarados', rarity: 'C', perPackRate: 0.06 },
    { id: 'B1-001', name: 'Other', set: 'B1', setName: 'Mega Rising', pack: 'Mega Altaria', rarity: 'C', perPackRate: 0.06 },
    { id: 'B4b-071', name: 'Froakie', set: 'B4b', setName: 'Deluxe Pack: Mega', pack: 'Deluxe Pack Mega', rarity: 'C', perPackRate: 0.0165 },
    { id: 'B4b-283', name: 'Froakie', set: 'B4b', setName: 'Deluxe Pack: Mega', pack: 'Deluxe Pack Mega', rarity: 'C', perPackRate: 0.003 },
    { id: 'A3-144', name: 'Rare Candy', set: 'A3', setName: 'Celestial Guardians', pack: 'Solgaleo', rarity: 'U', perPackRate: 0.042 },
    { id: 'A4b-373', name: 'Professor’s Research', set: 'A4b', setName: 'Deluxe Pack: ex', pack: 'Deluxe', rarity: 'SR', perPackRate: 0.0016 },
  ]

  it('core list: cards in at least half the lists, printings merged by name, rounded copies, key cards default to 2', () => {
    expect(coreList(deck).map((r) => [r.name, r.copies])).toEqual([
      ['Greninja ex', 2], ['Froakie', 2], ["Professor's Research", 2], ['Rare Candy', 1],
    ])
  })

  it('core list never goes over 20 cards', () => {
    const many = { highlightCards: [], otherCards: Array.from({ length: 15 }, (_, i) => ({ name: `C${i}`, category: 'pokemon', listRate: 1, avgCount: 2 })) }
    expect(coreList(many).reduce((s, r) => s + r.copies, 0)).toBe(20)
  })

  it('every printing counts: listed printings plus same-set reprints with identical stats, one option per expansion; Trainers by name, curly apostrophes too', () => {
    const fp = cardFingerprints([
      { set: 'B4b', number: 71, type: 'pokemon', element: 'water', stage: 'basic', health: 60 },
      { set: 'B4b', number: 283, type: 'pokemon', element: 'water', stage: 'basic', health: 60 },
    ])
    const { table, lists } = buildCostData([deck], cards, fp)
    const froakie = lists[0].find(([key]) => table.cards[key].name === 'Froakie')
    // Key: the most-played listed printing.
    expect(froakie[0]).toBe('B4b-283')
    const card = table.cards['B4b-283']
    expect(new Set(card.ids)).toEqual(new Set(['B4b-283', 'B1-071', 'B4b-071']))
    expect(card.options.map((o) => o.set)).toEqual(['B1', 'B4b'])
    // Both B4b printings in one booster: 1 − (1 − 0.0165)(1 − 0.003).
    const b4b = card.options.find((o) => o.set === 'B4b')
    expect(b4b.packs[0][0]).toBe('B4b|Deluxe Pack Mega')
    expect(b4b.packs[0][1]).toBeCloseTo(1 - (1 - 0.0165) * (1 - 0.003), 6)
    expect(b4b.rarities).toEqual(['C'])
    expect(lists[0]).toContainEqual(['A4b-373', 2])
    expect(table.cards['A4b-373']).toMatchObject({ category: 'trainer', options: [{ set: 'A4b', rarities: ['SR'] }] })
    expect(table.packs['B1|Mega Gyarados']).toBe('Mega Rising — Mega Gyarados')
    expect(table.packs['A4b|Deluxe']).toBe('Deluxe Pack: ex')
    expect(table.sets.B1).toEqual({ name: 'Mega Rising' })
  })

  it('rarities of all buyable printings are kept (points buy the cheapest); mission-only printings are not buyable', () => {
    const extra = [
      { id: 'C1-101', name: 'Giratina ex', set: 'C1', setName: 'Dual Fusion', pack: 'P', rarity: 'RR', perPackRate: 0.0111, ratesEstimated: true },
      { id: 'C1-181', name: 'Giratina ex', set: 'C1', setName: 'Dual Fusion', pack: 'P', rarity: 'SAR', perPackRate: 0.0107, ratesEstimated: true },
      { id: 'C1-190', name: 'Giratina ex', set: 'C1', setName: 'Dual Fusion', rarity: 'UR', perPackRate: 0, obtainable: 'mission' },
    ]
    const fp = cardFingerprints([101, 181, 190].map((number) => ({ set: 'C1', number, type: 'pokemon', health: 160 })))
    const { table } = buildCostData([{ highlightCards: [{ name: 'Giratina ex', cardId: 'C1-101', avgCount: 1 }], otherCards: [] }], extra, fp)
    const card = table.cards['C1-101']
    expect(card.ids).toContain('C1-190')
    expect(card.options).toEqual([{ set: 'C1', rarities: ['RR', 'SAR'], packs: [['C1|P', Number((1 - (1 - 0.0111) * (1 - 0.0107)).toPrecision(6))]] }])
    expect(card.options[0].packs[0][1]).toBeCloseTo(0.0217, 3)
    expect(table.sets.C1).toEqual({ name: 'Dual Fusion', estimated: true })
  })

  it('a card in no booster gets a name key and no packs', () => {
    const { table, lists } = buildCostData([{ highlightCards: [], otherCards: [{ name: 'Mystery', category: 'trainer', listRate: 1, avgCount: 1 }] }], cards)
    expect(lists[0]).toEqual([['name:Mystery', 1]])
    expect(table.cards['name:Mystery']).toMatchObject({ ids: [], options: [] })
  })
})
