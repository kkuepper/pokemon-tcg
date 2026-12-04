import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import type { DeckPageData } from '../types/deckPage'
import {
  cardLabel,
  formatDiff,
  formatRate,
  formatSnapshotDate,
  formatSnapshotRange,
  matchWinRate,
  qrFileName,
  showsTrackerSection,
  splitMatchups,
  TRACKER_MIN_CARDS,
  trackerStatus,
} from './deckPage'
import { DECK_TITLE_MAX, deckNotFoundMeta, deckPageDescription, deckPageMeta, deckPageTitle } from './deckPageMeta'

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

  it('one tracked printing of every card → can build now (2-ofs included)', () => {
    // The tracker records have-it per card id, not counts: one printing covers all copies.
    const owned = new Set(Object.values(PAGE.costTable.cards).map(c => c.ids[0]).filter(Boolean))
    const s = trackerStatus(PAGE.buildList, PAGE.costTable, owned)
    expect(PAGE.buildList.some(([, n]) => n === 2)).toBe(true)
    expect(s.canBuild).toBe(true)
    expect(s.missing).toEqual([])
    expect(s.cost.packs).toBe(0)
    expect(trackerStatus(PAGE.buildList, PAGE.costTable, new Set(allIds)).canBuild).toBe(true)
  })

  it('one untracked card is listed with all its copies', () => {
    const [key, copies] = PAGE.buildList.find(([k, n]) => n === 2 && PAGE.costTable.cards[k]?.ids.length)!
    const owned = new Set([...allIds].filter(id => !PAGE.costTable.cards[key].ids.includes(id)))
    const s = trackerStatus(PAGE.buildList, PAGE.costTable, owned)
    expect(s.canBuild).toBe(false)
    expect(s.missing.map(r => [r.key, r.need])).toEqual([[key, copies]])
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
    expect(deckPageTitle('Entei ex')).toBe('Entei ex Deck — Pokémon TCG Pocket Best List & Matchups')
    expect(deckPageTitle('Entei ex Charizard')).toBe('Entei ex Charizard Deck — Pokémon TCG Pocket Best List & Matchups')
    expect(deckPageTitle('Mega Charizard Y ex Entei ex')).toBe('Mega Charizard Y ex Entei ex Deck — TCG Pocket Best List')
    expect(deckPageTitle('Mega Mewtwo X ex Mega Diancie ex')).toBe('Mega Mewtwo X ex Mega Diancie ex Deck — TCG Pocket Best List')
    expect(deckPageTitle('X'.repeat(80)).length).toBeLessThanOrEqual(DECK_TITLE_MAX)
    for (const page of PAGES) {
      const t = deckPageTitle(page.name)
      expect(t.length, t).toBeLessThanOrEqual(DECK_TITLE_MAX)
      expect(t).toContain(page.name)
      const d = deckPageDescription(page)
      expect(d.length).toBeLessThanOrEqual(160)
      expect(d).toContain(page.name)
      expect(d).toMatch(/\d\.\d% win rate/)
      expect(d).toContain(formatRate(page.wins / page.games))
    }
    expect(deckPageMeta(PAGE).path).toBe(`/meta-decks/${PAGE.slug}`)
    expect(deckPageMeta(PAGE).image).toMatch(/^https:\/\/kkuepper\.github\.io\/pokemon-tcg\/images\/cards\/.+\.webp$/)
  })
  it('unknown slugs are noindex; deck pages are not', () => {
    expect(deckNotFoundMeta('nope').noindex).toBe(true)
    expect(deckPageMeta(PAGE).noindex).toBeUndefined()
  })
  it('QR file names', () => {
    expect(qrFileName('entei-ex', 0)).toBe('entei-ex-deck-code.png')
    expect(qrFileName('entei-ex', 2)).toBe('entei-ex-variant-3-deck-code.png')
  })
})

describe('one win-rate definition: wins ÷ games, ties included', () => {
  it('matches /meta-decks for the same deck', () => {
    const meta = JSON.parse(readFileSync(new URL('../../public/meta-decks.json', import.meta.url), 'utf8'))
    for (const page of PAGES) {
      const deck = meta.decks.find((d: { id: string }) => d.id === page.id)
      if (!deck) continue
      expect(formatRate(matchWinRate(page))).toBe(formatRate(deck.winRate))
    }
  })
  it('164-160-10 is 49.1%', () => {
    expect(formatRate(matchWinRate({ wins: 164, losses: 160, ties: 10 }))).toBe('49.1%')
  })
  it('one decimal everywhere', () => {
    expect(formatRate(0.5)).toBe('50.0%')
    expect(formatRate(0.12345)).toBe('12.3%')
    expect(formatRate(null)).toBe('—')
  })
})

describe('snapshot dates (Toronto time, same in prerender and browser)', () => {
  it('a snapshot just after midnight UTC is still the previous day in Toronto', () => {
    expect(formatSnapshotDate('2026-12-04T02:00:00Z')).toBe('Dec 3, 2026')
  })
  it('ranges print the year once', () => {
    expect(formatSnapshotRange('2026-11-27T02:00:00Z', '2026-12-04T02:00:00Z')).toBe('Nov 26 – Dec 3, 2026')
    expect(formatSnapshotRange('2026-12-28T12:00:00Z', '2027-01-04T12:00:00Z')).toBe('Dec 28, 2026 – Jan 4, 2027')
  })
})

describe('matchup table', () => {
  it('rows with enough games are shown, the rest go behind Show more', () => {
    const rows = [{ id: 'a', enoughData: true }, { id: 'b', enoughData: false }, { id: 'c', enoughData: true }]
    expect(splitMatchups(rows)).toEqual({ shown: [rows[0], rows[2]], more: [rows[1]] })
  })
})
