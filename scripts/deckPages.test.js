import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import jsQR from 'jsqr'
import { decodePayload, encodePayload } from '../src/vendor/tcgp-deck-qr/payload.js'
import { createQrMatrix, entityFromImage } from '../src/vendor/tcgp-deck-qr/qr.js'
import { buildCardResolver, buildDeckPages, decklistCounts, dragonEnergyByEntity, variantDeckCode } from './deckPages.js'
import { MATCHUP_MIN_GAMES, wilsonLowerBound } from './deckVariants.js'

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const DB = json('../node_modules/pokemon-tcg-pocket-database/dist/cards.json')
const EXTRA = json('../node_modules/pokemon-tcg-pocket-database/dist/cards.extra.json')
const SITE = json('../public/cards.json')
const resolver = buildCardResolver({ dbCards: DB, extra: EXTRA, siteCards: SITE })

/** QR matrix → RGBA pixels (4 px per module, 4-module quiet zone), as a camera or screenshot would give jsQR. */
function rasterize(matrix, scale = 4, margin = 4) {
  const side = (matrix.length + margin * 2) * scale
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const i = (((y + margin) * scale + dy) * side + (x + margin) * scale + dx) * 4
        data[i] = data[i + 1] = data[i + 2] = 0
      }
    }
  }))
  return { data, width: side, height: side }
}

function scan(payload) {
  const img = rasterize(createQrMatrix(payload))
  const read = jsQR(img.data, img.width, img.height)
  expect(read, 'QR not readable').not.toBeNull()
  return read
}

const counts = (ids) => {
  const m = new Map()
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1)
  return m
}

describe('card resolution (Limitless rows → game entities and site printings)', () => {
  it('maps alternate arts and reprints to one entity, and Limitless promo codes', () => {
    const regular = resolver.resolve({ name: 'Charizard ex', set: 'A1', number: '36' }, 'pokemon')
    const fullArt = resolver.resolve({ name: 'Charizard ex', set: 'A1', number: '253' }, 'pokemon')
    const otherCharizard = resolver.resolve({ name: 'Charizard ex', set: 'A2b', number: '10' }, 'pokemon')
    expect(regular.key).toBe('pk:360')
    expect(fullArt.key).toBe(regular.key)
    expect(otherCharizard.key).not.toBe(regular.key)
    expect(regular.site[0].id).toBe('A1-036')
    const ball = resolver.resolve({ name: 'Poké Ball', set: 'P-A', number: '5' }, 'trainer')
    expect(ball.key).toBe('tr:30')
    // straight vs curly apostrophe; the DB spells it Professor’s Research
    expect(resolver.resolve({ name: "Professor's Research" }, 'trainer').key).toBe('tr:40')
  })

  it('resolves the newest sets in cards.json (Legend of the Silver Ocean C2, Dual Fusion C1, and every other set)', () => {
    const sets = [...new Set(SITE.map((c) => c.set))]
    expect(sets).toContain('C2')
    expect(sets).toContain('C1')
    for (const set of sets) {
      const card = SITE.find((c) => c.set === set)
      const category = entityFromImage(card.image).type === 'pokemon' ? 'pokemon' : 'trainer'
      const r = resolver.resolve({ name: card.name, set, number: card.id.split('-')[1] }, category)
      expect(r.entityId, `${card.id} ${card.name}`).not.toBeNull()
    }
  })

  it('every card in cards.json has a game entity (so any list of them can be encoded)', () => {
    const missing = SITE.filter((c) => !entityFromImage(c.image)).map((c) => c.id)
    expect(missing).toEqual([])
  })

  it('a card it cannot resolve is keyed by name and blocks the deck code', () => {
    const info = new Map()
    const list = decklistCounts({
      pokemon: [{ name: 'Totally New Pokémon ex', set: 'Z9', number: '1', count: 2 }],
      trainer: [{ name: 'Poké Ball', set: 'P-A', number: '5', count: 2 }],
    }, resolver, info)
    expect([...list.keys()]).toEqual(['name:pokemon:totally new pokémon ex', 'tr:30'])
    const code = variantDeckCode(list, info)
    expect(code).toMatchObject({ qr: null, qrIssue: 'cards', qrMissing: ['Totally New Pokémon ex'] })
  })
})

describe('deck code QR round trip', () => {
  const decklist = {
    pokemon: [
      { count: 2, set: 'B2b', number: '7', name: 'Charmander' },
      { count: 2, set: 'B2b', number: '8', name: 'Charmeleon' },
      { count: 2, set: 'A4a', number: '10', name: 'Entei ex' },
      { count: 1, set: 'C1', number: '18', name: 'Charizard' },
      { count: 1, set: 'B1a', number: '14', name: 'Mega Charizard Y ex' },
    ],
    trainer: [
      { count: 2, set: 'B1', number: '217', name: 'Flame Patch' },
      { count: 2, set: 'P-A', number: '5', name: 'Poké Ball' },
      { count: 2, set: 'P-A', number: '7', name: "Professor's Research" },
      { count: 1, set: 'C1', number: '126', name: "Blue's Provocation" },
      { count: 1, set: 'B1', number: '223', name: 'May' },
      { count: 1, set: 'B4', number: '155', name: 'Rainbow Cave' },
      { count: 1, set: 'A3a', number: '64', name: 'Repel' },
      { count: 1, set: 'C1', number: '127', name: "Serena's Choice" },
      { count: 1, set: 'B4', number: '153', name: 'Wally' },
    ],
  }

  it('encodes a list, scans the QR and decodes the same cards, copies and Energy', () => {
    const info = new Map()
    const list = decklistCounts(decklist, resolver, info)
    const code = variantDeckCode(list, info)
    expect(code.qr).toBeTruthy()
    expect(code.energy).toEqual([2]) // Fire

    const read = scan(code.qr)
    expect(read.data).toBe(code.qr)
    expect(read.version).toBe(9) // the version the game prints

    const decoded = decodePayload(read.data)
    expect(decoded.pokemonIds.length + decoded.trainerIds.length).toBe(20)
    expect(decoded.energyTypes).toEqual([2])
    const want = new Map([...list].map(([k, n]) => [k, n]))
    const got = new Map([
      ...[...counts(decoded.pokemonIds)].map(([id, n]) => [`pk:${id}`, n]),
      ...[...counts(decoded.trainerIds)].map(([id, n]) => [`tr:${id}`, n]),
    ])
    expect(got).toEqual(want)
  })

  it('the vendored codec round-trips raw ids (trainer offset, 24-bit ids)', () => {
    const ids = { trainerIds: [30, 30, 40], pokemonIds: [360, 18340, 0xfffffe], energyTypes: [4, 8] }
    expect(decodePayload(encodePayload(ids))).toEqual(ids)
    expect(() => encodePayload({ ...ids, energyTypes: [10] })).toThrow(/not selectable/)
  })

  it('every committed deck-page variant with a code scans back to its 20-card list', () => {
    const dir = new URL('../public/deck-pages/', import.meta.url)
    const files = readdirSync(dir).filter((f) => f !== 'index.json')
    expect(files.length).toBeGreaterThan(10)
    let checked = 0
    for (const f of files) {
      const page = JSON.parse(readFileSync(new URL(f, dir), 'utf8'))
      for (const v of page.variants) {
        if (!v.qr) continue
        const decoded = decodePayload(scan(v.qr).data)
        const got = new Map([
          ...[...counts(decoded.pokemonIds)].map(([id, n]) => [`pk:${id}`, n]),
          ...[...counts(decoded.trainerIds)].map(([id, n]) => [`tr:${id}`, n]),
        ])
        expect(got, `${page.slug}`).toEqual(new Map(v.list))
        expect(decoded.energyTypes).toEqual(v.energy)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
  }, 30_000) // scans every committed QR code: ~1 s alone, over 5 s next to the rest of the suite
})

describe('buildDeckPages', () => {
  const list = (extra) => ({
    pokemon: [
      { count: 2, set: 'B2b', number: '7', name: 'Charmander' },
      { count: 2, set: 'B2b', number: '8', name: 'Charmeleon' },
      { count: 2, set: 'A4a', number: '10', name: 'Entei ex' },
      { count: 2, set: 'B1a', number: '14', name: 'Mega Charizard Y ex' },
    ],
    trainer: [
      { count: 2, set: 'P-A', number: '5', name: 'Poké Ball' },
      { count: 2, set: 'P-A', number: '7', name: "Professor's Research" },
      { count: 2, set: 'B1', number: '217', name: 'Flame Patch' },
      { count: 2, set: 'B1', number: '223', name: 'May' },
      ...extra,
    ],
  })
  const A = list([{ count: 2, set: 'A3a', number: '64', name: 'Repel' }, { count: 2, set: 'B4', number: '153', name: 'Wally' }])
  const B = list([{ count: 2, set: 'A3a', number: '64', name: 'Repel' }, { count: 1, set: 'B4', number: '153', name: 'Wally' }, { count: 1, set: 'B1', number: '225', name: 'Copycat' }])
  const deck = { id: 'fire-a1', name: 'Fire ex' }
  const other = { id: 'water-a1', name: 'Water ex' }
  const row = (player, decklist, wins, losses, d = deck) => ({ player, deck: d, decklist, record: { wins, losses, ties: 0 } })

  it('builds the page: variants, recommended list, deck code, matchups, cost list', () => {
    const standings = [
      row('p1', A, 20, 10), row('p2', A, 5, 5), row('p3', B, 3, 3),
      row('w1', A, 4, 4, other),
    ]
    const pairings = [
      { player1: 'p1', player2: 'w1', winner: 'p1', _deck1: 'fire-a1', _deck2: 'water-a1' },
      { player1: 'p2', player2: 'w1', winner: 'w1', _deck1: 'fire-a1', _deck2: 'water-a1' },
      { player1: 'p3', player2: 'x', winner: 'p3', _deck1: 'fire-a1' },
    ]
    const payload = {
      fetchedAt: '2026-12-03T00:00:00Z',
      decks: [
        { ...deck, meetsSampleGate: true, wins: 28, losses: 18, ties: 0, games: 46, deckEntries: 3, playShare: 0.75, highlightCards: [] },
        { ...other, meetsSampleGate: true, wins: 4, losses: 4, ties: 0, games: 8, deckEntries: 1, playShare: 0.25, highlightCards: [] },
      ],
    }
    const { index, pages } = buildDeckPages({ standings, pairings, payload, resolver, siteCards: SITE })
    expect(index.decks.map((d) => d.slug)).toEqual(['fire-ex', 'water-ex'])
    expect(index.stats).toMatchObject({ matches: 3, matchesBothDecksKnown: 2, clusteredLists: 4, archetypes: 2 })
    const page = pages.get('fire-ex')
    // A and B are 1 card apart: one variant of 3 lists, 28-18
    expect(page.variants).toHaveLength(1)
    expect(page.variants[0]).toMatchObject({ lists: 3, wins: 28, losses: 18, enoughData: true })
    expect(page.variants[0].list.reduce((n, [, c]) => n + c, 0)).toBe(20)
    expect(page.variants[0].qr).toBeTruthy()
    expect(page.matchups.rows).toEqual([expect.objectContaining({ opponentSlug: 'water-ex', wins: 1, losses: 1, games: 2, enoughData: false })])
    expect(page.buildList.reduce((n, [, c]) => n + c, 0)).toBe(20)
    expect(Object.keys(page.costTable.cards).length).toBe(page.buildList.length)
    expect(page.cards['pk:360'] ?? page.cards[page.variants[0].list[0][0]]).toBeTruthy()
  })
})

describe('committed deck pages follow the review rules', () => {
  const dir = new URL('../public/deck-pages/', import.meta.url)
  const pages = readdirSync(dir).filter((f) => f !== 'index.json').map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))
  const meta = JSON.parse(readFileSync(new URL('../public/meta-decks.json', import.meta.url), 'utf8'))

  it('win rate = wins ÷ games (ties included), Wilson on the same, header = /meta-decks', () => {
    for (const page of pages) {
      expect(meta.decks.find((d) => d.id === page.id)?.winRate, page.slug).toBeCloseTo(page.wins / page.games, 10)
      for (const v of page.variants) {
        expect(v.games).toBe(v.wins + v.losses + v.ties)
        expect(v.winRate, page.slug).toBeCloseTo(v.wins / v.games, 10)
        expect(v.wilson, page.slug).toBeCloseTo(wilsonLowerBound(v.wins, v.games), 4)
      }
      for (const m of page.matchups.rows) expect(m.winRate).toBeCloseTo(m.wins / m.games, 10)
    }
  })

  it('at most 2 Energy types; best / worst matchups have 10+ games', () => {
    for (const page of pages) {
      for (const v of page.variants) expect((v.energy ?? []).length, page.slug).toBeLessThanOrEqual(2)
      for (const id of [page.matchups.bestId, page.matchups.worstId].filter(Boolean)) {
        expect(page.matchups.rows.find((r) => r.opponentId === id).games).toBeGreaterThanOrEqual(MATCHUP_MIN_GAMES)
      }
    }
  })

  it('unique slugs', () => {
    expect(new Set(pages.map((p) => p.slug)).size).toBe(pages.length)
  })
})

describe('dragonEnergy.json', () => {
  it('every entry resolves to a Dragon Pokémon entity with selectable Energy', () => {
    const data = json('../src/data/dragonEnergy.json')
    const byEntity = dragonEnergyByEntity(data, resolver)
    expect(Object.keys(byEntity)).toHaveLength(Object.keys(data.cards).length)
    for (const values of Object.values(byEntity)) {
      expect(values.length).toBeGreaterThan(0)
      for (const v of values) expect(v).toBeGreaterThanOrEqual(1)
    }
  })
})
