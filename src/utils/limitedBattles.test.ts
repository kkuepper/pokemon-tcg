import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ALLOWED_EXCEPTION_IDS,
  LIMITED_CARDS,
  LIMITED_DECKS,
  LIMITED_EVENT,
  LIMITED_SIMULATION,
} from '../data/limitedBattles'
import {
  checkLimitedDeck,
  limitedDecksOverlap,
  filterAndSortLimitedDecks,
  isBudgetDeck,
  isCardLegalInLimited,
  isLimitedEventEnded,
  limitedDeckPayload,
  limitedDeckRows,
  
} from './limitedBattles'
import type { MissionDeckCost } from './stepUpMissions'

describe('limitedBattles rules and data', () => {
  it('recognizes C1, C2 and all 28 official exceptions as legal, and blocks older cards', () => {
    expect(ALLOWED_EXCEPTION_IDS.size).toBe(28)
    expect(isCardLegalInLimited('C1-056')).toBe(true)
    expect(isCardLegalInLimited('C2-014')).toBe(true)
    expect(isCardLegalInLimited('PROMO-A-007')).toBe(true)
    expect(isCardLegalInLimited('A2b-111')).toBe(true)
    expect(isCardLegalInLimited('A4b-373')).toBe(true)
    expect(isCardLegalInLimited('PROMO-C-002')).toBe(true)
    expect(isCardLegalInLimited('PROMO-C-017')).toBe(true)
    // Disallowed standard staples
    expect(isCardLegalInLimited('A3-144')).toBe(false) // Rare Candy
    expect(isCardLegalInLimited('A2-150')).toBe(false) // Cyrus
    expect(isCardLegalInLimited('A1-225')).toBe(false) // Sabrina
    expect(isCardLegalInLimited('B1-225')).toBe(false) // Copycat
    expect(isCardLegalInLimited('PROMO-C-001')).toBe(false) // Not in exception list
  })

  it('every curated Limited deck has 20 legal cards, <=2 copies per name, and a valid QR payload', () => {
    expect(LIMITED_DECKS.length).toBeGreaterThanOrEqual(6)
    for (const deck of LIMITED_DECKS) {
      const check = checkLimitedDeck(deck)
      expect(check, deck.id).toEqual({
        ok: true,
        totalCards: 20,
        illegalCards: [],
        overCopyNames: [],
      })
      const rows = limitedDeckRows(deck)
      expect(rows.pokemon.length).toBeGreaterThan(0)
      expect(rows.trainers.length).toBeGreaterThan(0)
      const payload = limitedDeckPayload(deck)
      expect(payload.length).toBeGreaterThan(10)
    }
  })

  it('matches the saved deckgym-core simulation results exactly', () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'tools/deckgym-core/results/limited-c2-c1.json'), 'utf8'),
    )
    expect(raw.gamesPerPair).toBe(LIMITED_SIMULATION.gamesPerPair)
    expect(raw.totalGames).toBe(LIMITED_SIMULATION.totalGames)
    const byId = new Map<string, any>(raw.decks.map((d: any) => [d.id, d]))
    for (const deck of LIMITED_DECKS) {
      const saved = byId.get(deck.id)
      expect(saved, `missing saved result for ${deck.id}`).toBeTruthy()
      expect(deck.winRate).toBe(saved.winRate)
      expect(deck.ci95).toBe(saved.ci95)
      expect(deck.wins).toBe(saved.wins)
      expect(deck.losses).toBe(saved.losses)
      expect(deck.draws).toBe(saved.draws)
      expect(deck.games).toBe(saved.games)
      expect(deck.favMatchups).toBe(saved.favMatchups)
      expect(deck.bestMatchups, deck.id).toEqual(saved.bestMatchups)
      expect(deck.worstMatchups, deck.id).toEqual(saved.worstMatchups)
    }
  })

  it('switches event status at Jan 15 2027 06:00 UTC, after the final 05:59 minute', () => {
    expect(isLimitedEventEnded(new Date('2027-01-02T12:00:00Z'))).toBe(false)
    expect(isLimitedEventEnded(new Date('2027-01-15T05:58:59Z'))).toBe(false)
    expect(isLimitedEventEnded(new Date(LIMITED_EVENT.endsAt))).toBe(false)
    expect(isLimitedEventEnded(new Date('2027-01-15T05:59:59.999Z'))).toBe(false)
    expect(isLimitedEventEnded(new Date('2027-01-15T06:00:00Z'))).toBe(true)
    expect(isLimitedEventEnded(new Date('2027-01-16T00:00:00Z'))).toBe(true)
  })

  it('treats decks with overlapping confidence intervals as roughly even', () => {
    const ordered = [...LIMITED_DECKS].sort((a, b) => b.winRate - a.winRate)
    expect(limitedDecksOverlap(ordered[0], ordered[1])).toBe(true)
    expect(limitedDecksOverlap(ordered[0], ordered[3])).toBe(false)
    expect(limitedDecksOverlap(ordered[3], ordered[0])).toBe(false)
  })

  it('filters budget/top decks and sorts by win rate or cheapest cost', () => {
    const costs = new Map<string, MissionDeckCost>(
      LIMITED_DECKS.map((d, i) => [
        d.id,
        {
          scratch: { packs: (LIMITED_DECKS.length - i) * 20, rows: [] } as unknown as MissionDeckCost['scratch'],
          missing: null,
          missingRows: [],
        },
      ]),
    )
    const byWr = filterAndSortLimitedDecks(LIMITED_DECKS, 'all', 'winRate', costs)
    expect(byWr[0].winRate).toBeGreaterThanOrEqual(byWr[1].winRate)

    const byCheap = filterAndSortLimitedDecks(LIMITED_DECKS, 'all', 'cheapest', costs)
    expect(byCheap[0].id).toBe(LIMITED_DECKS[LIMITED_DECKS.length - 1].id)

    const budget = filterAndSortLimitedDecks(LIMITED_DECKS, 'budget', 'winRate', costs)
    expect(budget.length).toBeGreaterThanOrEqual(1)
    expect(budget.every((d) => isBudgetDeck(d))).toBe(true)
    expect(LIMITED_CARDS['C2-065'].isEx).toBe(false)
  })
})
