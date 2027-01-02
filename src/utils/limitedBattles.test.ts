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
  buildLimitedCostTable,
  limitedDeckCost,
  limitedDeckPayload,
  limitedDeckRows,
  
} from './limitedBattles'
import type { MissionDeckCost } from './stepUpMissions'
import type { Card } from '../types/card'
import { decodePayload, ENERGY_VALUES } from '../vendor/tcgp-deck-qr/payload.js'
import { entityFromImage } from '../vendor/tcgp-deck-qr/qr.js'
import { liveFreeCards } from './deckCost'
import { FREE_CARDS } from './metaDecksMeta'

type SavedRate = { wins: number; losses: number; draws: number; games: number }
function readSaved(): any {
  return JSON.parse(readFileSync(resolve(process.cwd(), 'tools/deckgym-core/results/limited-c2-c1.json'), 'utf8'))
}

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
    for (const key of Object.keys(LIMITED_SIMULATION) as (keyof typeof LIMITED_SIMULATION)[]) {
      expect(raw[key], key).toBe(LIMITED_SIMULATION[key])
    }
    expect(raw.player).toBe('s:reply=1')
    const byId = new Map<string, any>(raw.decks.map((d: any) => [d.id, d]))
    for (const deck of LIMITED_DECKS) {
      const saved = byId.get(deck.id)
      expect(saved, `missing saved result for ${deck.id}`).toBeTruthy()
      expect(deck.name).toBe(saved.name)
      expect(deck.cards, deck.id).toEqual(saved.cards)
      expect(deck.energy, deck.id).toBe(saved.energy)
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

  it('derives every rate, margin and matchup from the saved 11-deck matrix', () => {
    const raw = readSaved()
    const ids: string[] = raw.decks.map((d: any) => d.id)
    const byId = new Map<string, any>(raw.decks.map((d: any) => [d.id, d]))
    expect(ids).toHaveLength(11)
    let total = 0
    for (const id of ids) {
      let wins = 0, losses = 0, draws = 0, games = 0
      const matchups: { id: string; name: string; winRate: number }[] = []
      for (const other of ids) {
        const cell: SavedRate | null = raw.matrix[id][other]
        if (id === other) {
          expect(cell).toBeNull()
          continue
        }
        expect(cell, id + ' vs ' + other).toBeTruthy()
        const m = cell!
        expect(m.games).toBe(LIMITED_SIMULATION.gamesPerPair)
        expect(m.wins + m.losses + m.draws).toBe(m.games)
        const reverse: SavedRate = raw.matrix[other][id]
        expect(m.wins).toBe(reverse.losses)
        expect(m.draws).toBe(reverse.draws)
        wins += m.wins
        losses += m.losses
        draws += m.draws
        games += m.games
        matchups.push({ id: other, name: byId.get(other).name, winRate: m.wins / m.games })
      }
      const saved = byId.get(id)
      const winRate = wins / games
      expect(saved, id).toMatchObject({ wins, losses, draws, games, winRate })
      expect(saved.ci95).toBeCloseTo(1.96 * Math.sqrt((winRate * (1 - winRate)) / games), 12)
      expect(saved.favMatchups).toBe(matchups.filter((m) => m.winRate > 0.5).length)
      expect(saved.bestMatchups).toEqual([...matchups].sort((a, b) => b.winRate - a.winRate).slice(0, 2))
      expect(saved.worstMatchups).toEqual([...matchups].sort((a, b) => a.winRate - b.winRate).slice(0, 2))
      total += games
    }
    expect(total / 2).toBe(LIMITED_SIMULATION.totalGames)
  })

  it('encodes every card and the Energy in each QR payload, with complete evolution lines', () => {
    const db = JSON.parse(readFileSync(resolve(process.cwd(), 'public/cards.json'), 'utf8')) as Card[]
    const dbById = new Map(db.map((c) => [c.id, c]))
    for (const card of Object.values(LIMITED_CARDS)) {
      if (card.promo) continue
      const site = dbById.get(card.id)
      expect(site, card.id).toBeTruthy()
      expect(site!.name).toBe(card.name)
      expect(site!.image).toBe(card.image)
    }
    for (const deck of LIMITED_DECKS) {
      const pokemonIds: number[] = []
      const trainerIds: number[] = []
      const names = new Set(deck.cards.map(([id]) => LIMITED_CARDS[id].name))
      for (const [id, copies] of deck.cards) {
        const card = LIMITED_CARDS[id]
        const entity = entityFromImage(card.image)
        expect(entity, id).toBeTruthy()
        for (let i = 0; i < copies; i++) (card.category === 'pokemon' ? pokemonIds : trainerIds).push(entity!.id)
        const from = dbById.get(id)?.evolvesFrom
        if (from) expect(names.has(from), deck.id + ': ' + card.name + ' needs ' + from).toBe(true)
      }
      const decoded = decodePayload(limitedDeckPayload(deck))
      const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b)
      expect(sorted(decoded.pokemonIds), deck.id).toEqual(sorted(pokemonIds))
      expect(sorted(decoded.trainerIds), deck.id).toEqual(sorted(trainerIds))
      expect(decoded.pokemonIds.length + decoded.trainerIds.length).toBe(20)
      expect(decoded.energyTypes, deck.id).toEqual([ENERGY_VALUES.get(deck.energy.toLowerCase())])
    }
    const rabbit = LIMITED_DECKS.find((d) => d.id === 'community-game8-rabbit-jumping')!
    expect(rabbit.energy).toBe('Psychic')
    expect(rabbit.credit?.links[0].url).toBe('https://game8.co/games/Pokemon-TCG-Pocket/archives/651845')
    expect(LIMITED_DECKS.find((d) => d.id === 'community-whiscash-clodsire')!.credit?.kind).toBe('inspired')
  })

  it('prices every deck with purchasable cards and free Shop cards', () => {
    const db = JSON.parse(readFileSync(resolve(process.cwd(), 'public/cards.json'), 'utf8')) as Card[]
    const table = buildLimitedCostTable(db)
    const free = liveFreeCards(FREE_CARDS.freeCards, new Date('2027-01-02T12:00:00Z'))
    const packs = new Map<string, number>()
    for (const deck of LIMITED_DECKS) {
      const cost = limitedDeckCost(deck, table, free).scratch
      expect(Number.isFinite(cost.packs), deck.id).toBe(true)
      expect(cost.packs, deck.id).toBeGreaterThan(0)
      expect(cost.notInPacks, deck.id).toEqual([])
      packs.set(deck.id, cost.packs)
    }
    const cheapest = [...packs.entries()].sort((a, b) => a[1] - b[1])[0][0]
    expect(cheapest).toBe('community-game8-rabbit-jumping')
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
    expect(ordered.map((d) => d.id)).toEqual([
      'piplup-lugia',
      'mega-mewtwo-x-mew',
      'piplup-mega-starmie',
      'community-whiscash-clodsire',
      'community-game8-rabbit-jumping',
      'lycanroc-clodsire-rika',
      'fuecoco-mega-delphox',
      'mega-skarmory-perrserker',
    ])
    expect(LIMITED_DECKS.map((d) => d.id)).toEqual(ordered.map((d) => d.id))
    expect(limitedDecksOverlap(ordered[0], ordered[1])).toBe(false)
    expect(limitedDecksOverlap(ordered[4], ordered[5])).toBe(true)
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
    expect(budget.map((d) => d.id)).toEqual(['community-game8-rabbit-jumping'])
    expect(budget.every((d) => isBudgetDeck(d))).toBe(true)
    expect(LIMITED_CARDS['C1-116'].isEx).toBe(false)
    const top = filterAndSortLimitedDecks(LIMITED_DECKS, 'top', 'winRate', costs)
    expect(top.map((d) => d.id)).toEqual(['piplup-lugia', 'mega-mewtwo-x-mew', 'piplup-mega-starmie'])
  })
})
