import { describe, expect, it } from 'vitest'
import { deckLabels, isMultiDeckRow, labelFor, tournamentResults } from './multiDeck.js'

const deck = (id) => ({ id, name: id.toUpperCase(), icons: [] })
const list = (name) => ({ pokemon: [{ count: 2, set: 'A1', number: '1', name }], trainer: [] })

// Shaped like a Limitless multi-deck event: decks and lists by slot, games with the slots used.
const multiStandings = [
  { player: 'ann', name: 'Ann', placing: 1, record: { wins: 2, losses: 0, ties: 0 }, decks: { 1: deck('fire'), 2: deck('water') }, decklists: { 1: list('Charmander'), 2: list('Squirtle') } },
  { player: 'bob', name: 'Bob', placing: 2, record: { wins: 1, losses: 1, ties: 0 }, decks: { 1: deck('grass'), 2: deck('fire') }, decklists: { 1: list('Bulbasaur'), 2: list('Vulpix') } },
  { player: 'cat', name: 'Cat', placing: 3, record: { wins: 0, losses: 2, ties: 0 }, decks: { 1: deck('water'), 2: deck('grass') }, decklists: { 1: list('Psyduck') } },
]
const multiPairings = [
  // 2-1 for ann: fire beats grass, water loses to fire, fire beats fire (bob's slot 2).
  {
    round: 1, phase: 1, table: 1, player1: 'ann', player2: 'bob', winner: 'ann',
    games: { 1: { p1deck: '1', p2deck: '1', winner: 'ann' }, 2: { p1deck: '2', p2deck: '2', winner: 'bob' }, 3: { p1deck: '1', p2deck: '2', winner: 'ann' } },
  },
  // No per-game details: the result stands, the decks are unknown.
  { round: 1, phase: 1, table: 2, player1: 'cat', player2: 'bob', winner: 'bob', games: {} },
  // An unplayed third game and a game without bob's slot.
  {
    round: 2, phase: 1, table: 1, player1: 'bob', player2: 'cat', winner: 'bob', match: 'T8-1',
    games: { 1: { p1deck: '1', p2deck: '1', winner: 'bob' }, 2: { p1deck: '1', winner: 'bob' }, 3: { p1deck: '2', p2deck: '2' } },
  },
  { round: 3, phase: 1, table: null, player1: 'ann', winner: -1, games: {} },
]

describe('tournamentResults', () => {
  it('leaves single-deck events as they are, with each player’s deck on their pairings', () => {
    const standings = [
      { player: 'ann', record: { wins: 1, losses: 0, ties: 0 }, deck: deck('fire'), decklist: list('Charmander') },
      { player: 'bob', record: { wins: 0, losses: 1, ties: 0 }, deck: deck('water') },
      { player: 'cat', record: { wins: 0, losses: 0, ties: 0 }, deck: null },
    ]
    const pairings = [{ player1: 'ann', player2: 'bob', winner: 'ann', games: { 1: { winner: 'ann' } } }, { player1: 'cat', winner: -1 }]
    const r = tournamentResults(standings, pairings)
    expect(r.multiDeck).toBe(false)
    r.standings.forEach((row, i) => expect(row).toBe(standings[i]))
    expect(r.pairings).toEqual([
      { ...pairings[0], _deck1: 'fire', _deck2: 'water' },
      { ...pairings[1], _deck1: null, _deck2: null },
    ])
  })

  it('splits a multi-deck player into one entry per registered deck, with that deck’s games as its record', () => {
    const r = tournamentResults(multiStandings, multiPairings)
    expect(r.multiDeck).toBe(true)
    const rows = r.standings.map((s) => [s.player, s._slot, s.deck.id, s.decklist?.pokemon[0].name ?? null, s.record])
    expect(rows).toEqual([
      ['ann', '1', 'fire', 'Charmander', { wins: 2, losses: 0, ties: 0 }],
      ['ann', '2', 'water', 'Squirtle', { wins: 0, losses: 1, ties: 0 }],
      ['bob', '1', 'grass', 'Bulbasaur', { wins: 2, losses: 1, ties: 0 }],
      ['bob', '2', 'fire', 'Vulpix', { wins: 1, losses: 1, ties: 0 }],
      ['cat', '1', 'water', 'Psyduck', { wins: 0, losses: 1, ties: 0 }],
      ['cat', '2', 'grass', null, { wins: 0, losses: 0, ties: 0 }],
    ])
    expect(r.standings[0]).toMatchObject({ name: 'Ann', placing: 1 })
    expect(r.standings.some((s) => 'decks' in s || 'decklists' in s)).toBe(false)
    expect(isMultiDeckRow(multiStandings[0])).toBe(true)
    expect(isMultiDeckRow(r.standings[0])).toBe(false)
  })

  it('turns a multi-deck match into one pairing per played game, with the decks used', () => {
    const r = tournamentResults(multiStandings, multiPairings)
    const games = r.pairings.map((p) => [p.round, p.player1, p.player2, p.winner, p._game ?? null, p._deck1, p._deck2])
    expect(games).toEqual([
      [1, 'ann', 'bob', 'ann', 1, 'fire', 'grass'],
      [1, 'ann', 'bob', 'bob', 2, 'water', 'fire'],
      [1, 'ann', 'bob', 'ann', 3, 'fire', 'fire'],
      [1, 'cat', 'bob', 'bob', null, null, null],
      [2, 'bob', 'cat', 'bob', 1, 'grass', 'water'],
      [2, 'bob', 'cat', 'bob', 2, 'grass', null],
      [3, 'ann', undefined, -1, null, null, null],
    ])
    expect(r.pairings[0]).toMatchObject({ phase: 1, table: 1, _slot1: '1', _slot2: '1' })
    expect(r.pairings[4]).toMatchObject({ match: 'T8-1' })
    expect(r.pairings[5]).toMatchObject({ _slot1: '1', _slot2: null })
    expect(r.pairings[0].games).toBeUndefined()
  })

  it('counts a tied game for both decks', () => {
    const standings = multiStandings.slice(0, 2)
    const pairings = [{ player1: 'ann', player2: 'bob', winner: 0, games: { 1: { p1deck: '2', p2deck: '1', winner: 0 } } }]
    const r = tournamentResults(standings, pairings)
    expect(r.pairings).toEqual([expect.objectContaining({ winner: 0, _deck1: 'water', _deck2: 'grass' })])
    expect(r.standings.find((s) => s.player === 'ann' && s._slot === '2').record).toEqual({ wins: 0, losses: 0, ties: 1 })
    expect(r.standings.find((s) => s.player === 'bob' && s._slot === '1').record).toEqual({ wins: 0, losses: 0, ties: 1 })
  })
})

describe('deckLabels', () => {
  it('labels single-deck players by key and multi-deck decks by key and slot', () => {
    const key = (p) => `k-${p}`
    const labels = deckLabels([{ player: 'dan', deck: deck('fire') }, { player: 'eve', deck: null }, ...multiStandings.slice(0, 1)], key)
    expect([...labels]).toEqual([
      ['k-dan', 'fire'],
      ['k-ann#1', 'fire'],
      ['k-ann#2', 'water'],
    ])
    expect(labelFor(labels, 'k-dan', undefined)).toBe('fire')
    expect(labelFor(labels, 'k-ann', '2')).toBe('water')
    // A multi-deck player without a slot (no per-game details) has no single deck.
    expect(labelFor(labels, 'k-ann', null)).toBeNull()
    expect(labelFor(labels, 'k-eve', undefined)).toBeNull()
  })
})
