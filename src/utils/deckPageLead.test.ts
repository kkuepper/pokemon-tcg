import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { deckCost, formatF2pWeeks, liveFreeCards, type CostTable, type FreeCardEntry } from './deckCost'
import { FREE_CARDS, roundPacks } from './metaDecksMeta'
import { deckPageCost, deckPageRentals, rentalLastDay, rentalMatchCards } from './deckPageLead'
import type { DeckPageData } from '../types/deckPage'

const DEC_20 = new Date('2026-12-20T12:00:00Z')
const RENTALS = FREE_CARDS.rentals

const DIR = new URL('../../public/deck-pages/', import.meta.url)
const PAGES: DeckPageData[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'retired.json')
  .map((f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')))

const TABLE: CostTable = {
  packs: { 'C2|Lugia': 'Legend of the Silver Ocean — Lugia', 'A3|Solgaleo': 'Celestial Guardians — Solgaleo' },
  sets: { C2: { name: 'Legend of the Silver Ocean', estimated: true }, A3: { name: 'Celestial Guardians' } },
  cards: {
    'C2-001': { name: 'Lugia ex', category: 'pokemon', ids: ['C2-001'], options: [{ set: 'C2', rarities: ['RR'], packs: [['C2|Lugia', 0.0166]] }] },
    'A3-144': { name: 'Rare Candy', category: 'trainer', ids: ['A3-144'], options: [{ set: 'A3', rarities: ['U'], packs: [['A3|Solgaleo', 0.04]] }] },
  },
}
const LUGIA_PAGE = {
  buildList: [['C2-001', 2], ['A3-144', 1]] as [string, number][],
  costTable: TABLE,
  highlightCards: [{ name: 'Lugia ex', img: 'C2/1' }],
}

describe('deck page cost (same as /meta-decks)', () => {
  it('every committed deck page: deckCost(buildList, costTable, live free cards), formatF2pWeeks and "about N packs"', () => {
    expect(PAGES.length).toBeGreaterThan(5)
    const free = liveFreeCards(FREE_CARDS.freeCards, DEC_20)
    for (const page of PAGES) {
      const lead = deckPageCost(page, FREE_CARDS.freeCards, DEC_20)!
      const expected = deckCost(page.buildList, page.costTable, { free })
      expect(lead.cost.packs).toBe(expected.packs)
      expect(lead.weeks).toBe(formatF2pWeeks(expected.packs))
      expect(lead.packs).toBe(expected.packs > 0 ? `about ${roundPacks(expected.packs).toLocaleString('en-US')} packs` : null)
    }
  })

  it('prices the recommended list: the list the deck code encodes', () => {
    for (const page of PAGES) {
      const copies = (l: [string, number][]) => l.reduce((n, [, c]) => n + c, 0)
      expect(copies(page.buildList)).toBe(copies(page.variants[0].list))
      expect(page.buildList.length).toBe(page.variants[0].list.length)
    }
  })

  it('subtracts free cards only while they are live', () => {
    const live = deckPageCost(LUGIA_PAGE, FREE_CARDS.freeCards, DEC_20)!
    expect(live.cost.rows.find((r) => r.name === 'Rare Candy')).toMatchObject({ free: 1, need: 0 })
    // The Handy Card missions end Jan 28 2027 00:00 UTC.
    const after = deckPageCost(LUGIA_PAGE, FREE_CARDS.freeCards, new Date('2027-01-28T00:00:00Z'))!
    expect(after.cost.rows.find((r) => r.name === 'Rare Candy')).toMatchObject({ free: 0, need: 1 })
    expect(after.cost.packs).toBeGreaterThanOrEqual(live.cost.packs)
  })

  it('a live rental never lowers the cost: its key card is still priced', () => {
    const lead = deckPageCost(LUGIA_PAGE, FREE_CARDS.freeCards, DEC_20)!
    expect(deckPageRentals(LUGIA_PAGE.highlightCards, RENTALS, DEC_20).match?.deck).toBe('Lugia ex Deck')
    expect(lead.cost.rows.find((r) => r.name === 'Lugia ex')).toMatchObject({ free: 0, need: 2 })
    expect(lead.cost.packs).toBeGreaterThan(0)
  })

  it('flags estimated pull rates like /meta-decks (a key card priced in an estimated set)', () => {
    expect(deckPageCost(LUGIA_PAGE, FREE_CARDS.freeCards, DEC_20)!.estimated).toBe(true)
    const noEstimate = { ...LUGIA_PAGE, costTable: { ...TABLE, sets: { ...TABLE.sets, C2: { name: 'Legend of the Silver Ocean' } } } }
    expect(deckPageCost(noEstimate, FREE_CARDS.freeCards, DEC_20)!.estimated).toBe(false)
  })

  it('nothing to show without a build list; "no packs needed" when free cards cover it', () => {
    expect(deckPageCost({ ...LUGIA_PAGE, buildList: [] }, FREE_CARDS.freeCards, DEC_20)).toBeNull()
    const candy: FreeCardEntry[] = FREE_CARDS.freeCards.filter((e) => e.name === 'Rare Candy')
    const lead = deckPageCost({ ...LUGIA_PAGE, buildList: [['A3-144', 1]] }, candy, DEC_20)!
    expect(lead.weeks).toBe('F2P: no packs needed')
    expect(lead.packs).toBeNull()
  })
})

describe('deck page rentals', () => {
  it('Silver Ocean rentals are listed from Dec 16 01:00 UTC with their last day (Jan 27, Pacific)', () => {
    const r = deckPageRentals([], RENTALS, DEC_20)
    expect(r.groups).toEqual([
      { setName: 'Legend of the Silver Ocean', until: 'Jan 27', decks: ['Lugia ex Deck', 'Mega Delphox ex Deck', 'Grimsley Deck'] },
    ])
    expect(r.match).toBeNull()
    expect(r.matchText).toBeNull()
    expect(deckPageRentals([], RENTALS, new Date('2027-01-28T00:58:59Z')).groups[0]?.decks).toHaveLength(3)
  })

  it('before the launch only the Dual Fusion rentals show; after Jan 28 00:59 UTC nothing does', () => {
    const before = deckPageRentals([], RENTALS, new Date('2026-12-16T00:59:59Z'))
    expect(before.groups.map((g) => [g.setName, g.until])).toEqual([['Dual Fusion', 'Dec 15']])
    expect(deckPageRentals([], RENTALS, new Date('2027-01-28T00:59:00Z')).groups).toEqual([])
    expect(deckPageRentals(LUGIA_PAGE.highlightCards, RENTALS, new Date('2027-01-28T00:59:00Z')).matchText).toBeNull()
  })

  it('points out a matching rental by key card name within the rental set (the C2 ids are not in the data yet)', () => {
    expect(RENTALS.filter((r) => r.set === 'C2').every((r) => r.highlightCardIds.length === 0)).toBe(true)
    expect(deckPageRentals(LUGIA_PAGE.highlightCards, RENTALS, DEC_20).matchText).toBe('You can try a Lugia ex deck as a rental until Jan 27.')
    expect(deckPageRentals([{ name: 'Mega Delphox ex', img: 'C2/30' }], RENTALS, DEC_20).matchText).toBe(
      'You can try a Mega Delphox ex deck as a rental until Jan 27.',
    )
    // Another set's printing of the same name is not the rental's card.
    expect(deckPageRentals([{ name: 'Lugia ex', img: 'B9/1' }], RENTALS, DEC_20).match).toBeNull()
    // Not live yet: no match.
    expect(deckPageRentals(LUGIA_PAGE.highlightCards, RENTALS, new Date('2026-12-16T00:59:59Z')).match).toBeNull()
  })

  it('no committed (pre-Silver Ocean) deck matches a live rental on Dec 20', () => {
    for (const page of PAGES) expect(deckPageRentals(page.highlightCards, RENTALS, DEC_20).match).toBeNull()
  })

  it('reads key cards from the deck page image path', () => {
    expect(rentalMatchCards([{ name: 'Lugia ex', img: 'C2/12' }, { name: 'Grimsley' }])).toEqual([
      { name: 'Lugia ex', imageSet: 'C2', imageNum: 12 },
      { name: 'Grimsley' },
    ])
  })

  it('last day is the day before an exclusive end, in Pacific time', () => {
    expect(rentalLastDay('2027-01-28T00:59:00Z')).toBe('Jan 27')
    expect(rentalLastDay('2026-12-16T01:00:00Z')).toBe('Dec 15')
    expect(rentalLastDay(null)).toBeNull()
  })
})
