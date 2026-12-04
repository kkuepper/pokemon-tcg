import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import type { DeckPageData } from '../types/deckPage'
import { cardLabel, formatDiff, qrFileName, showsTrackerSection, TRACKER_MIN_CARDS, trackerStatus } from './deckPage'
import { deckPageDescription, deckPageMeta, deckPageTitle } from './deckPageMeta'

const dir = new URL('../../public/deck-pages/', import.meta.url)
const PAGES: DeckPageData[] = readdirSync(dir)
  .filter(f => f !== 'index.json')
  .map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))
const PAGE = [...PAGES].sort((a, b) => b.games - a.games)[0]

describe('tracker section gating', () => {
  it('shows only for more than 100 tracked cards', () => {
    expect(TRACKER_MIN_CARDS).toBe(100)
    expect(showsTrackerSection(0)).toBe(false)
    expect(showsTrackerSection(100)).toBe(false)
    expect(showsTrackerSection(101)).toBe(true)
  })
})

describe('trackerStatus', () => {
  const allIds = new Set(Object.values(PAGE.costTable.cards).flatMap(c => c.ids))

  it('owning a printing of every card (two printings for 2-ofs) → can build now', () => {
    // The tracker records one "have it" per printing: a 2-of needs two printings, or it's one copy short.
    const owned = new Set(allIds)
    const s = trackerStatus(PAGE.buildList, PAGE.costTable, owned)
    const short = s.missing.map(r => r.key)
    for (const key of short) {
      // only 2-ofs whose card has a single printing on the site can be short
      expect(PAGE.costTable.cards[key].ids.length).toBeLessThan(2)
    }
    const covered = trackerStatus(
      PAGE.buildList.filter(([k]) => !short.includes(k)),
      PAGE.costTable,
      owned,
    )
    expect(covered.canBuild).toBe(true)
    expect(covered.missing).toEqual([])
    expect(covered.cost.packs).toBe(0)
  })

  it('an empty collection → every trackable card missing, with packs to open', () => {
    const s = trackerStatus(PAGE.buildList, PAGE.costTable, new Set())
    expect(s.canBuild).toBe(false)
    expect(s.missing.length + s.unchecked.length).toBe(PAGE.buildList.length)
    expect(s.missing.reduce((n, r) => n + r.need, 0)).toBeGreaterThan(10)
    expect(s.cost.packs).toBeGreaterThan(0)
    expect(s.cost.sets.length).toBeGreaterThan(0)
  })
})

describe('variant diff', () => {
  const cards = {
    'tr:1': { name: 'Sabrina', category: 'trainer' as const },
    'tr:2': { name: 'Rocky Helmet', category: 'trainer' as const },
    'tr:3': { name: 'Poké Ball', category: 'trainer' as const },
    'pk:1': { name: 'Charmander', category: 'pokemon' as const, id: 'A1-033' },
    'pk:2': { name: 'Charmander', category: 'pokemon' as const, id: 'B2b-007' },
  }
  it('added cards first, removed ones flagged for strike-through', () => {
    expect(formatDiff({ added: [['tr:1', 1], ['tr:2', 1]], removed: [['tr:3', 2]] }, cards)).toEqual([
      { text: '+1 Sabrina', removed: false },
      { text: '+1 Rocky Helmet', removed: false },
      { text: '−2 Poké Ball', removed: true },
    ])
    expect(formatDiff(undefined, cards)).toEqual([])
  })
  it('two different cards with the same name get their card numbers', () => {
    expect(cardLabel('pk:1', cards)).toBe('Charmander (A1-033)')
    expect(cardLabel('tr:1', cards)).toBe('Sabrina')
  })
  it('committed pages: every diff turns the recommended list into the variant', () => {
    for (const page of PAGES) {
      const base = new Map(page.variants[0].list)
      for (const v of page.variants.slice(1)) {
        const out = new Map(base)
        for (const [k, n] of v.diff!.added) out.set(k, (out.get(k) ?? 0) + n)
        for (const [k, n] of v.diff!.removed) out.set(k, (out.get(k) ?? 0) - n)
        for (const [k, n] of [...out]) if (n === 0) out.delete(k)
        expect(out).toEqual(new Map(v.list))
      }
    }
  })
})

describe('deck page meta', () => {
  it('title shape, description ≤ 160 chars with the win rate', () => {
    expect(deckPageTitle('Entei ex Charizard')).toBe('Entei ex Charizard Deck in Pokémon TCG Pocket: Best List, Matchups + Deck Code')
    for (const page of PAGES) {
      const d = deckPageDescription(page)
      expect(d.length).toBeLessThanOrEqual(160)
      expect(d).toContain(page.name)
      expect(d).toMatch(/\d% win rate/)
    }
    expect(deckPageMeta(PAGE).path).toBe(`/meta-decks/${PAGE.slug}`)
    expect(deckPageMeta(PAGE).image).toMatch(/^https:\/\/kkuepper\.github\.io\/pokemon-tcg\/images\/cards\/.+\.webp$/)
  })
  it('QR file names', () => {
    expect(qrFileName('entei-ex', 0)).toBe('entei-ex-deck-code.png')
    expect(qrFileName('entei-ex', 2)).toBe('entei-ex-variant-3-deck-code.png')
  })
})
