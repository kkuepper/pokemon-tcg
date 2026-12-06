import { describe, expect, it } from 'vitest'
import { deckStrengths, fieldStrength, fitRatings, recordMatches, strengthMatches } from './deckStrength.js'
import { playerKey } from './matchHistory.js'

let uid = 0
/** A fresh player name, so a test controls exactly who plays more than once. */
const fresh = (tag = 'p') => `${tag}${++uid}`

/** One Limitless pairing: `result` is player 1's (1 win, 0 loss, 0.5 tie). */
function match(p1, d1, p2, d2, result) {
  return { player1: p1, player2: p2, _deck1: d1, _deck2: d2, winner: result === 0.5 ? 0 : result === 1 ? p1 : p2 }
}

/** `wins` wins and `losses` losses of deck a against deck b, every match between new players. */
function series(a, b, wins, losses) {
  const out = []
  for (let i = 0; i < wins; i++) out.push(match(fresh(), a, fresh(), b, 1))
  for (let i = 0; i < losses; i++) out.push(match(fresh(), a, fresh(), b, 0))
  return out
}

function gamesOf(pairings) {
  const games = new Map()
  for (const p of pairings) for (const d of [p._deck1, p._deck2]) if (d) games.set(d, (games.get(d) ?? 0) + 1)
  return games
}

describe('strengthMatches', () => {
  it('keeps decided matches and ties, skips byes and unreported results', () => {
    const rows = strengthMatches([
      { player1: 'a', player2: 'b', winner: 'a', _deck1: 'x', _deck2: 'y', _tournament: 't1' },
      { player1: 'a', player2: 'b', winner: 'b', _deck1: 'x' },
      { player1: 'a', player2: 'b', winner: 0 },
      { player1: 'a', winner: -1, _deck1: 'x' },
      { player1: 'a', player2: 'b', winner: -1 },
      { player1: 'a', player2: 'b' },
      { player1: 'a', player2: 'b', winner: 'someone else' },
    ])
    const [a, b] = [playerKey('a'), playerKey('b')]
    expect(rows).toEqual([
      { p1: a, p2: b, d1: 'x', d2: 'y', y: 1, w: 1, g: 't1' },
      { p1: a, p2: b, d1: 'x', d2: null, y: 0, w: 1, g: null },
      { p1: a, p2: b, d1: null, d2: null, y: 0.5, w: 1, g: null },
    ])
  })
})

describe('fitRatings', () => {
  it('rates a deck that wins above one that loses, and shrinks toward even', () => {
    const r = fitRatings(strengthMatches(series('good', 'bad', 30, 10)))
    expect(r.winChance('good', 'bad')).toBeGreaterThan(0.5)
    // 75% raw: the estimate moves toward it, not all the way.
    expect(r.winChance('good', 'bad')).toBeLessThan(0.75)
    expect(r.winChance('good', 'bad') + r.winChance('bad', 'good')).toBeCloseTo(1, 10)
    expect(r.winChance('good', 'good')).toBe(0.5)
  })

  it('credits a strong pilot, not the deck, for one player winning everything', () => {
    // Deck "solo": one player goes 8-0. Deck "crowd": eight players go 1-0 each.
    const solo = fresh('solo')
    const pairings = [
      ...Array.from({ length: 8 }, () => match(solo, 'solo', fresh(), 'field', 1)),
      ...series('crowd', 'field', 8, 0),
    ]
    const r = fitRatings(strengthMatches(pairings))
    expect(r.player(playerKey(solo))).toBeGreaterThan(0)
    expect(r.winChance('crowd', 'field')).toBeGreaterThan(r.winChance('solo', 'field'))
  })

  it('a pilot who wins with every deck lifts none of them much', () => {
    const pro = fresh('pro')
    const pairings = [
      ...Array.from({ length: 6 }, () => match(pro, 'a', fresh(), 'field', 1)),
      ...Array.from({ length: 6 }, () => match(pro, 'b', fresh(), 'field', 1)),
      ...series('c', 'field', 6, 0),
    ]
    const r = fitRatings(strengthMatches(pairings))
    expect(r.player(playerKey(pro))).toBeGreaterThan(r.deck('a'))
    expect(r.winChance('c', 'field')).toBeGreaterThan(r.winChance('a', 'field'))
  })
})

describe('deckStrengths', () => {
  it('ranks a deck with lucky pairings below one with the same record against strong decks', () => {
    // "strong" beats "weak" 30-10. "tough" goes 12-8 against strong, "easy" 12-8 against weak.
    const pairings = [...series('strong', 'weak', 30, 10), ...series('tough', 'strong', 12, 8), ...series('easy', 'weak', 12, 8)]
    const s = deckStrengths(strengthMatches(pairings), gamesOf(pairings), { runs: 20 })
    expect(s.get('tough').strength).toBeGreaterThan(s.get('easy').strength)
  })

  it('trusts 30-10 over a 3-0 start', () => {
    const pairings = [...series('proven', 'field', 30, 10), ...series('hot', 'field', 3, 0), ...series('field', 'other', 20, 20)]
    const s = deckStrengths(strengthMatches(pairings), gamesOf(pairings), { runs: 20 })
    expect(s.get('proven').strength).toBeGreaterThan(s.get('hot').strength)
    expect(s.get('hot').strength).toBeGreaterThan(0.5)
  })

  it('weights matchups by how often you meet each deck', () => {
    // Both 20-20 overall. "counter" beats the popular deck, "niche" beats the rare one.
    const pairings = [
      ...series('counter', 'popular', 15, 5),
      ...series('counter', 'rare', 5, 15),
      ...series('niche', 'popular', 5, 15),
      ...series('niche', 'rare', 15, 5),
    ]
    const games = new Map([['popular', 400], ['rare', 20], ['counter', 40], ['niche', 40]])
    const s = deckStrengths(strengthMatches(pairings), games, { runs: 20 })
    expect(s.get('counter').strength).toBeGreaterThan(0.5)
    expect(s.get('counter').strength).toBeGreaterThan(s.get('niche').strength)
  })

  it('gives a range around the estimate, the same on every run', () => {
    const pairings = [...series('a', 'b', 25, 15), ...series('b', 'c', 20, 20), ...series('a', 'c', 12, 10)]
    const games = gamesOf(pairings)
    const first = deckStrengths(strengthMatches(pairings), games, { runs: 40 })
    const again = deckStrengths(strengthMatches(pairings), games, { runs: 40 })
    expect([...first]).toEqual([...again])
    for (const { strength, low, high } of first.values()) {
      expect(low).toBeLessThanOrEqual(strength)
      expect(high).toBeGreaterThanOrEqual(strength)
      expect(high).toBeGreaterThan(low)
    }
    // Field-weighted strengths average out to about 50%.
    const total = [...games.values()].reduce((a, b) => a + b, 0)
    const mean = [...first].reduce((n, [d, v]) => n + (games.get(d) / total) * v.strength, 0)
    expect(mean).toBeCloseTo(0.5, 2)
  })

  it('resamples whole tournaments: one tournament leaves nothing to resample', () => {
    const pairings = [...series('a', 'b', 25, 15), ...series('b', 'c', 20, 20), ...series('a', 'c', 12, 10)]
    const games = gamesOf(pairings)
    const oneEvent = deckStrengths(strengthMatches(pairings.map((p) => ({ ...p, _tournament: 'only' }))), games, { runs: 20 })
    for (const { strength, low, high } of oneEvent.values()) expect([low, high]).toEqual([strength, strength])
    const twoEvents = deckStrengths(strengthMatches(pairings.map((p, i) => ({ ...p, _tournament: `t${i % 2}` }))), games, { runs: 20 })
    for (const { low, high } of twoEvents.values()) expect(high).toBeGreaterThan(low)
  })

  it('handles no games and decks without matches', () => {
    expect(deckStrengths([], new Map()).size).toBe(0)
    const s = deckStrengths([], new Map([['lonely', 3]]), { runs: 5 })
    expect(s.get('lonely')).toEqual({ strength: 0.5, low: 0.5, high: 0.5 })
  })
})

describe('fieldStrength', () => {
  it('is the share-weighted chance to win', () => {
    const r = { winChance: (a, b) => (a === b ? 0.5 : a === 'x' ? 0.6 : 0.4) }
    expect(fieldStrength(r, 'x', [['x', 0.5], ['y', 0.5]])).toBeCloseTo(0.55)
  })
})

describe('history and recency', () => {
  it('weights a match by its age: half as much one half-life older', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    const [fresh1, old] = strengthMatches(
      [
        { player1: 'a', player2: 'b', winner: 'a', _date: '2026-12-05T00:00:00Z' },
        { player1: 'a', player2: 'b', winner: 'a', _date: '2026-11-28T00:00:00Z' },
      ],
      { now, halfLife: 7 },
    )
    expect(fresh1.w).toBe(1)
    expect(old.w).toBeCloseTo(0.5)
  })

  it('reads cached records with the same player keys as live pairings', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    const live = strengthMatches([{ player1: 'ann', player2: 'bob', winner: 'ann', _deck1: 'x', _deck2: 'y', _date: '2026-12-04T00:00:00Z' }], { now })
    const cached = recordMatches([{ id: 't9', date: '2026-11-20T00:00:00Z', matches: [[playerKey('ann'), playerKey('bob'), 'x', 'y', 0.5]] }], { now, halfLife: 7 })
    expect(cached[0].p1).toBe(live[0].p1)
    expect(cached[0]).toMatchObject({ d1: 'x', d2: 'y', y: 0.5, g: 't9' })
    expect(cached[0].w).toBeCloseTo(0.5 ** (15 / 7))
  })

  it('older weeks still inform a deck this week has barely seen', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    const thisWeek = series('rising', 'field', 2, 2).map((p) => ({ ...p, _date: '2026-12-04T00:00:00Z' }))
    const lastWeeks = series('rising', 'field', 30, 10).map((p) => ({ ...p, _date: '2026-11-21T00:00:00Z' }))
    const games = new Map([['rising', 4], ['field', 4]])
    const without = deckStrengths(strengthMatches(thisWeek, { now }), games, { runs: 10 })
    const withHistory = deckStrengths([...strengthMatches(thisWeek, { now }), ...strengthMatches(lastWeeks, { now })], games, { runs: 10 })
    expect(without.get('rising').strength).toBeCloseTo(0.5, 2)
    expect(withHistory.get('rising').strength).toBeGreaterThan(0.52)
  })
})
