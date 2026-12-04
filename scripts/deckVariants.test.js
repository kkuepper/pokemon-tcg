import { describe, expect, it } from 'vitest'
import {
  buildMatchupTable,
  clusterLists,
  deckSlugs,
  diffLists,
  inferEnergy,
  listDistance,
  listKey,
  rankVariants,
  matchWinRate,
  VARIANT_MIN_GAMES,
  wilsonLowerBound,
  wilsonUpperBound,
} from './deckVariants.js'

/** 20-card list from { card: copies }. */
const L = (obj) => new Map(Object.entries(obj))
const BASE = { a: 2, b: 2, c: 2, d: 2, e: 2, f: 2, g: 2, h: 2, i: 2, j: 1, k: 1 }
const entry = (cards, wins = 0, losses = 0, ties = 0) => ({ cards: L(cards), wins, losses, ties })

describe('listDistance', () => {
  it('is the number of cards swapped: one card for another = 1', () => {
    expect(listDistance(L(BASE), L(BASE))).toBe(0)
    expect(listDistance(L(BASE), L({ ...BASE, k: 0, z: 1 }))).toBe(1)
    // −2 Poké Ball, +1 Sabrina, +1 Rocky Helmet
    expect(listDistance(L(BASE), L({ ...BASE, a: 0, sabrina: 1, helmet: 1 }))).toBe(2)
    expect(listDistance(L(BASE), L({ ...BASE, a: 0, b: 1, x: 2, y: 1 }))).toBe(3)
  })

  it('is symmetric and ignores zero counts in the key', () => {
    const a = L(BASE)
    const b = L({ ...BASE, j: 0, k: 0, x: 2 })
    expect(listDistance(a, b)).toBe(listDistance(b, a))
    expect(listKey(L({ ...BASE, zz: 0 }))).toBe(listKey(L(BASE)))
  })
})

describe('clusterLists', () => {
  it('merges identical lists, then lists ≤ 2 cards from the most-played centroid', () => {
    const near1 = { ...BASE, k: 0, z: 1 } // d = 1
    const near2 = { ...BASE, a: 0, y: 1, z: 1 } // d = 2
    const far = { ...BASE, a: 0, b: 1, x: 2, y: 1 } // d = 3
    const clusters = clusterLists([
      entry(BASE, 3, 1),
      entry(BASE, 2, 2),
      entry(BASE, 1, 0),
      entry(near1, 1, 1),
      entry(near2, 0, 3, 1),
      entry(far, 4, 0),
      entry(far, 3, 1),
    ])
    expect(clusters).toHaveLength(2)
    const [main, other] = clusters
    expect(main.key).toBe(listKey(L(BASE)))
    expect(main).toMatchObject({ lists: 5, wins: 7, losses: 7, ties: 1, games: 15 })
    expect(other.key).toBe(listKey(L(far)))
    expect(other).toMatchObject({ lists: 2, wins: 7, losses: 1, games: 8 })
  })

  it('only joins the centroid, never a member (no chaining past 2 cards)', () => {
    const step1 = { ...BASE, k: 0, z: 1 }
    const step3 = { ...BASE, k: 0, j: 0, a: 1, x: 1, y: 1, z: 1 } // 3 from BASE, 2 from step1
    const clusters = clusterLists([entry(BASE), entry(BASE), entry(step1), entry(step3)])
    expect(clusters.map((c) => c.lists)).toEqual([3, 1])
  })

  it('is deterministic regardless of input order', () => {
    const lists = [entry(BASE, 1), entry({ ...BASE, k: 0, z: 1 }, 2), entry({ ...BASE, a: 0, b: 1, x: 2, y: 1 }, 3)]
    const a = clusterLists(lists).map((c) => [c.key, c.lists])
    const b = clusterLists([...lists].reverse()).map((c) => [c.key, c.lists])
    expect(b).toEqual(a)
  })
})

describe('wilsonLowerBound', () => {
  it('matches the textbook values', () => {
    expect(wilsonLowerBound(0, 0)).toBe(0)
    expect(wilsonLowerBound(5, 10)).toBeCloseTo(0.2366, 3)
    expect(wilsonLowerBound(60, 100)).toBeCloseTo(0.5020, 3)
    expect(wilsonLowerBound(10, 10)).toBeCloseTo(0.7225, 3)
  })

  it('prefers a large sample at 60% to a small one at 70%', () => {
    expect(wilsonLowerBound(120, 200)).toBeGreaterThan(wilsonLowerBound(7, 10))
  })

  it('upper bound mirrors the lower bound', () => {
    expect(wilsonUpperBound(0, 0)).toBe(1)
    expect(wilsonUpperBound(5, 10)).toBeCloseTo(1 - wilsonLowerBound(5, 10), 6)
    expect(wilsonUpperBound(30, 100)).toBeCloseTo(0.3958, 3)
  })
})

describe('win rate: wins ÷ all games, ties included (same as /meta-decks)', () => {
  it('Mega Charizard Y ex Entei ex recommended list, 164-160-10: 49.1%, not 50.6%', () => {
    const r = { wins: 164, losses: 160, ties: 10 }
    expect(matchWinRate(r)).toBeCloseTo(164 / 334, 10)
    expect((matchWinRate(r) * 100).toFixed(1)).toBe('49.1')
    const [v] = rankVariants([{ key: 'x', ...r, games: 334, lists: 1 }])
    expect(v.winRate).toBeCloseTo(0.491, 3)
    expect(v.wilson).toBeCloseTo(wilsonLowerBound(164, 334), 10)
    expect(v.wilson).toBeCloseTo(0.4378, 4)
  })
})

describe('rankVariants', () => {
  const v = (key, wins, losses, ties = 0, lists = 1) => ({ key, wins, losses, ties, games: wins + losses + ties, lists })

  it('ranks by Wilson lower bound of wins over all games; ties count as games, not wins', () => {
    const ranked = rankVariants([v('small', 21, 9), v('big', 120, 80), v('tied', 20, 10, 30), v('few-ties', 20, 8, 2)])
    // LB: 120/200 → 0.531, 21/30 → 0.521, 20/30 → 0.488, 20/60 → 0.223
    expect(ranked.map((r) => r.key)).toEqual(['big', 'small', 'few-ties', 'tied'])
    const tied = ranked.find((r) => r.key === 'tied')
    expect(tied.winRate).toBeCloseTo(20 / 60)
    expect(tied.wilson).toBeCloseTo(wilsonLowerBound(20, 60))
  })

  it(`puts variants under ${VARIANT_MIN_GAMES} games after the rest, labelled too little data, by games`, () => {
    const ranked = rankVariants([
      v('perfect-but-thin', 29, 0), // 29 games: below the threshold
      v('ok', 16, 14), // exactly 30 games
      v('thin-more-games', 10, 15),
      v('weak', 10, 40),
    ])
    expect(ranked.map((r) => r.key)).toEqual(['ok', 'weak', 'perfect-but-thin', 'thin-more-games'])
    expect(ranked.map((r) => r.enoughData)).toEqual([true, true, false, false])
  })

  it('a 30-game threshold counts ties as games played', () => {
    const [r] = rankVariants([v('x', 14, 14, 2)])
    expect(r.enoughData).toBe(true)
  })
})

describe('diffLists', () => {
  it('lists added and removed copies against the base, most copies first', () => {
    const base = L(BASE)
    const other = L({ ...BASE, a: 0, sabrina: 1, helmet: 1 })
    expect(diffLists(base, other)).toEqual({ added: [['helmet', 1], ['sabrina', 1]], removed: [['a', 2]] })
    expect(diffLists(base, base)).toEqual({ added: [], removed: [] })
    expect(diffLists(base, L({ ...BASE, j: 2, a: 1 }))).toEqual({ added: [['j', 1]], removed: [['a', 1]] })
  })
})

describe('buildMatchupTable', () => {
  const opponents = [
    { id: 'a', name: 'A', slug: 'a' },
    { id: 'b', name: 'B', slug: 'b' },
    { id: 'c', name: 'C', slug: 'c' },
    { id: 'd', name: 'D', slug: 'd' },
  ]
  it('greys out low-sample rows and picks best/worst only from rows with enough games', () => {
    const row = new Map([
      ['a', { wins: 8, losses: 4, ties: 0 }], // 66.7%, 12 games
      ['b', { wins: 3, losses: 9, ties: 1 }], // 3/13, 13 games
      ['c', { wins: 5, losses: 0, ties: 0 }], // 100% but 5 games
      ['d', { wins: 0, losses: 6, ties: 0 }], // 0% but 6 games
    ])
    const t = buildMatchupTable(row, opponents, 10)
    expect(t.bestId).toBe('a')
    expect(t.worstId).toBe('b')
    expect(t.rows.map((r) => [r.opponentId, r.enoughData])).toEqual([['b', true], ['a', true], ['d', false], ['c', false]])
    expect(t.rows.find((r) => r.opponentId === 'b').winRate).toBe(3 / 13)
  })

  it('best by Wilson lower bound and worst by upper bound, not by raw win rate', () => {
    const row = new Map([
      ['a', { wins: 9, losses: 1, ties: 0 }], // 90% over 10: LB 0.596
      ['b', { wins: 70, losses: 30, ties: 0 }], // 70% over 100: LB 0.604 → best
      ['c', { wins: 1, losses: 9, ties: 0 }], // 10% over 10: UB 0.404
      ['d', { wins: 30, losses: 70, ties: 0 }], // 30% over 100: UB 0.396 → worst
    ])
    expect(buildMatchupTable(row, opponents, 10)).toMatchObject({ bestId: 'b', worstId: 'd' })
  })

  it('ties count as games: 10 games of which 4 ties is enough data', () => {
    const t = buildMatchupTable(new Map([['a', { wins: 3, losses: 3, ties: 4 }]]), opponents, 10)
    expect(t.rows[0]).toMatchObject({ games: 10, winRate: 0.3, enoughData: true })
  })

  it('no best or worst without enough games; one qualifying row is only best', () => {
    expect(buildMatchupTable(new Map([['a', { wins: 1, losses: 0, ties: 0 }]]), opponents, 10)).toMatchObject({ bestId: null, worstId: null })
    expect(buildMatchupTable(new Map([['a', { wins: 5, losses: 6, ties: 0 }]]), opponents, 10)).toMatchObject({ bestId: 'a', worstId: null })
  })
})

describe('inferEnergy', () => {
  it('uses the ex / Mega Pokémon types, most copies first', () => {
    expect(inferEnergy([
      { name: 'Charmander', count: 2, element: 'fire' },
      { name: 'Mantyke', count: 2, element: 'water' },
      { name: 'Mega Charizard Y ex', count: 1, element: 'fire' },
      { name: 'Entei ex', count: 2, element: 'fire' },
    ])).toEqual([2])
    expect(inferEnergy([
      { name: 'Hoopa ex', count: 2, element: 'darkness' },
      { name: 'Mega Absol ex', count: 1, element: 'darkness' },
      { name: 'Giratina ex', count: 2, element: 'psychic' },
    ])).toEqual([7, 5])
  })

  it('falls back to all Pokémon when the ex is Colourless, and skips Colourless types', () => {
    expect(inferEnergy([
      { name: 'Mega Altaria ex', count: 2, element: 'colorless' },
      { name: 'Espeon', count: 2, element: 'psychic' },
    ])).toEqual([5])
  })

  it('drops types with under a third of the weight, and never picks more than 2', () => {
    // Dedenne ex Indeedee ex, variant 2: Lightning 2, Grass 1, Psychic 1 → Lightning only (was all three).
    expect(inferEnergy([
      { name: 'Dedenne ex', count: 2, element: 'lightning' },
      { name: 'Oricorio', count: 2, element: 'lightning' },
      { name: 'Indeedee ex', count: 1, element: 'psychic' },
      { name: 'Teal Mask Ogerpon ex', count: 1, element: 'grass' },
    ])).toEqual([4])
    // Variant 1: Dedenne ex ×2, Indeedee ex ×2 → both.
    expect(inferEnergy([
      { name: 'Dedenne ex', count: 2, element: 'lightning' },
      { name: 'Indeedee ex', count: 2, element: 'psychic' },
      { name: 'Oricorio', count: 2, element: 'lightning' },
    ])).toEqual([4, 5])
    // Three equal types: still only two.
    expect(inferEnergy([
      { name: 'A ex', count: 2, element: 'fire' },
      { name: 'B ex', count: 2, element: 'water' },
      { name: 'C ex', count: 2, element: 'grass' },
    ])).toEqual([1, 2])
  })

  it('Dragon attackers need a hand-checked entry; without one the Energy is unknown', () => {
    const rayquaza = { name: 'Mega Rayquaza ex', count: 2, element: 'dragon', entityId: 123 }
    expect(inferEnergy([rayquaza, { name: 'Dratini', count: 2, element: 'dragon' }])).toBeNull()
    expect(inferEnergy([rayquaza], { 123: [2, 4] })).toEqual([2, 4])
  })
})

describe('deckSlugs', () => {
  it('kebab-cases the Limitless label, falling back to the deck id on a clash', () => {
    const slugs = deckSlugs([
      { id: 'entei-ex-a4a-charizard-c1', name: 'Entei ex Charizard' },
      { id: 'mega-x-b1', name: 'Mega X' },
      { id: 'mega-x-c1', name: 'Mega X' },
      { id: 'flabebe-b1', name: 'Flabébé' },
    ])
    expect(slugs.get('entei-ex-a4a-charizard-c1')).toBe('entei-ex-charizard')
    expect(slugs.get('mega-x-b1')).toBe('mega-x-b1')
    expect(slugs.get('mega-x-c1')).toBe('mega-x-c1')
    expect(slugs.get('flabebe-b1')).toBe('flabebe')
  })

  it('never gives two decks the same slug', () => {
    const decks = [
      { id: 'mega-x-b1', name: 'Mega X B1' }, // its own name slug: mega-x-b1
      { id: 'mega-x-b1.', name: 'Mega X' }, // clash → id fallback, which is taken → -2
      { id: 'mega-x-c1', name: 'Mega X' },
      { id: 'pikachu', name: 'Raichu' }, // its own name slug: raichu
      { id: 'raichu', name: 'Pikachu ex' },
      { id: 'raichu-2', name: 'Pikachu ex' }, // clash → ids raichu (taken) → raichu-2, raichu-2 (taken) → raichu-2-2
    ]
    const slugs = deckSlugs(decks)
    expect(slugs.get('mega-x-b1')).toBe('mega-x-b1')
    expect(slugs.get('mega-x-b1.')).toBe('mega-x-b1-2')
    expect(slugs.get('mega-x-c1')).toBe('mega-x-c1')
    expect(slugs.get('pikachu')).toBe('raichu')
    expect(slugs.get('raichu')).toBe('raichu-2')
    expect(slugs.get('raichu-2')).toBe('raichu-2-2')
    expect(new Set(slugs.values()).size).toBe(slugs.size)
  })
})
