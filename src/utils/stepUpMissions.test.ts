import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import jsQR from 'jsqr'
import {
  ADVANCED_BATTLES,
  C2_TASK_MIN,
  CUSTOM_DECK_LABEL,
  ENERGY_VALUE,
  EXPERT_BATTLES,
  MISSION_CARDS,
  MISSION_DECKS,
  SHARED_TASK_TEXT,
  TASK_KINDS,
  typeOnlyTaskText,
  type MissionDeck,
} from '../data/stepUpMissions'
import type { Card } from '../types/card'
import { decodePayload } from '../vendor/tcgp-deck-qr/payload.js'
import { createQrMatrix, entityFromImage } from '../vendor/tcgp-deck-qr/qr.js'
import { liveFreeCards } from './deckCost'
import { FREE_CARDS } from './metaDecksMeta'
import {
  ALL_TASK_IDS,
  buildMissionCostTable,
  cardPath,
  checkDeck,
  coverageMatrix,
  coversAllListTasks,
  deckCoverage,
  deckPayload,
  deckQrFileName,
  deckRows,
  isC2,
  isEx,
  meetsTask,
  minimumDeckCount,
  missionDeckCost,
  openTasksFor,
  parseProgress,
  printingIds,
  remainingTasks,
  serializeProgress,
  taskId,
} from './stepUpMissions'

const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T
interface DbCard { set: string; number: number; name: string; image: string }
interface ExtraCard { set: string; number: number; element?: string; type?: string }
const SITE = json<Card[]>('../../public/cards.json')
const DB = json<DbCard[]>('../../node_modules/pokemon-tcg-pocket-database/dist/cards.json')
const EXTRA = json<ExtraCard[]>('../../node_modules/pokemon-tcg-pocket-database/dist/cards.extra.json')

const deck = (id: string): MissionDeck => {
  const d = MISSION_DECKS.find(x => x.id === id)
  if (!d) throw new Error(id)
  return d
}
const CORE = MISSION_DECKS.filter(d => d.role === 'core')
const battle = (id: string) => EXPERT_BATTLES.find(b => b.id === id)!
/** Inside the event, with the C2 rentals and solo-battle mission cards live. */
const NOW = new Date('2026-12-21T12:00:00Z')
const FREE = liveFreeCards(FREE_CARDS.freeCards, NOW)

/** QR matrix → RGBA pixels, as a screenshot would give jsQR. */
function scan(payload: string) {
  const matrix = createQrMatrix(payload)
  const scale = 4, margin = 4
  const side = (matrix.length + margin * 2) * scale
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = (((y + margin) * scale + dy) * side + (x + margin) * scale + dx) * 4
      data[i] = data[i + 1] = data[i + 2] = 0
    }
  }))
  return jsQR(data, side, side)
}

describe('mission data', () => {
  it('has 6 Expert battles × 5 tasks = 30 tasks, 4 of them shared', () => {
    expect(EXPERT_BATTLES).toHaveLength(6)
    expect(TASK_KINDS).toHaveLength(5)
    expect(ALL_TASK_IDS).toHaveLength(30)
    expect(new Set(ALL_TASK_IDS).size).toBe(30)
    expect(Object.keys(SHARED_TASK_TEXT).sort()).toEqual(['c2Cards', 'noEx', 'noPoints', 'noStadium'])
    expect(typeOnlyTaskText('Grass')).toBe('Win this battle with a deck whose Pokémon are only Grass type')
  })

  it('asks for Grass, Fire, Water, Water, Psychic and Fire', () => {
    expect(EXPERT_BATTLES.map(b => [b.boss, b.requiredType])).toEqual([
      ['Mega Delphox ex', 'Grass'],
      ['Mega Starmie ex', 'Fire'],
      ['Alolan Raichu', 'Water'],
      ['Mega Eelektross ex', 'Water'],
      ['Galarian Perrserker ex', 'Psychic'],
      ['Lugia ex', 'Fire'],
    ])
  })

  it('every opponent list (Expert and Advanced) has 20 cards and at most 2 of a name', () => {
    for (const b of [...EXPERT_BATTLES, ...ADVANCED_BATTLES]) {
      expect(b.opponentList.reduce((s, [, n]) => s + n, 0), b.id).toBe(20)
      const names = b.opponentList.map(([name]) => name)
      expect(new Set(names).size, b.id).toBe(names.length)
      for (const [, n] of b.opponentList) expect(n).toBeLessThanOrEqual(2)
    }
    expect(ADVANCED_BATTLES).toHaveLength(3)
    for (const b of ADVANCED_BATTLES) expect(b.tasks).toHaveLength(4)
  })

  it('counter decks link to well-formed /meta-decks slugs', () => {
    for (const b of EXPERT_BATTLES) {
      for (const c of [b.noPointsCounter, b.typeOnlyCounter]) expect(c.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      // The type-only counter really is the battle's type.
      expect(b.typeOnlyCounter.type).toBe(b.requiredType)
    }
  })

  it('labels every deck as a custom build', () => {
    expect(CUSTOM_DECK_LABEL).toBe('Custom budget mission build')
  })
})

describe('mission cards resolve against the card data', () => {
  const siteById = new Map(SITE.map(c => [c.id, c]))

  it('every non-promo card is in public/cards.json with the same name and image', () => {
    for (const card of Object.values(MISSION_CARDS).filter(c => !c.promo)) {
      const site = siteById.get(card.id)
      expect(site, card.id).toBeDefined()
      expect(site!.name, card.id).toBe(card.name)
      expect(site!.image, card.id).toBe(card.image)
      expect(cardPath(card)).toBe(`/${card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${card.id.toLowerCase()}`)
    }
  })

  it('Promo-A shop cards match the card database and have no odds page', () => {
    const promos = Object.values(MISSION_CARDS).filter(c => c.promo)
    expect(promos.map(c => c.id).sort()).toEqual(['PROMO-A-002', 'PROMO-A-005', 'PROMO-A-007'])
    for (const card of promos) {
      const n = Number(card.id.split('-').pop())
      const rec = DB.find(r => r.set === 'PROMO-A' && Number(r.number) === n)
      expect(rec?.image, card.id).toBe(card.image)
      expect(rec?.name.replace(/[’']/g, "'"), card.id).toBe(card.name.replace(/[’']/g, "'"))
      expect(siteById.has(card.id)).toBe(false)
      expect(cardPath(card)).toBeNull()
      // Free for every player: the shop sells them per copy.
      expect(FREE.some(f => f.sourceType === 'shop' && f.quantity === null && f.name.replace(/[’']/g, "'") === card.name.replace(/[’']/g, "'"))).toBe(true)
    }
  })

  it('every card has a deck-code id of the right kind', () => {
    for (const card of Object.values(MISSION_CARDS)) {
      const entity = entityFromImage(card.image)
      expect(entity, card.id).not.toBeNull()
      expect(entity!.type, card.id).toBe(card.category)
      if (card.category === 'pokemon') expect(card.type, card.id).toBeDefined()
    }
  })

  it('Pokémon types agree with the card database wherever it has them', () => {
    let checked = 0
    for (const card of Object.values(MISSION_CARDS).filter(c => c.category === 'pokemon')) {
      const [set, num] = [card.id.slice(0, card.id.lastIndexOf('-')), Number(card.id.split('-').pop())]
      const x = EXTRA.find(e => e.set === set && Number(e.number) === num)
      if (!x?.element) continue
      expect(x.element, card.id).toBe(card.type!.toLowerCase())
      checked++
    }
    expect(checked).toBeGreaterThanOrEqual(5)
  })

  it('no mission card is a Stadium (Sunken Temple stays out)', () => {
    expect(Object.values(MISSION_CARDS).filter(c => c.stadium)).toEqual([])
  })

  it('ex and C2 flags come from the name and the printing', () => {
    expect(isEx(MISSION_CARDS['C2-079'])).toBe(true)
    expect(isEx(MISSION_CARDS['C2-025'])).toBe(true)
    expect(isEx(MISSION_CARDS['A2-053'])).toBe(false)
    expect(isEx({ category: 'trainer', name: 'Rex' })).toBe(false)
    expect(isC2(MISSION_CARDS['C2-085'])).toBe(true)
    expect(isC2(MISSION_CARDS['A3-144'])).toBe(false)
    // An older printing of a reprinted card isn't a C2 card.
    expect(isC2({ id: 'A1-098' })).toBe(false)
  })
})

describe('deck legality and mission rules', () => {
  it('has 4 core decks (Grass, Fire, Water, Psychic) and 2 optimizers', () => {
    expect(CORE.map(d => checkDeck(d).singleType)).toEqual(['Grass', 'Fire', 'Water', 'Psychic'])
    expect(MISSION_DECKS.filter(d => d.role === 'optimizer').map(d => d.id)).toEqual(['no-ex-oricorio-magnezone', 'c2-lugia-piplup'])
  })

  it.each(MISSION_DECKS.map(d => [d.id, d] as const))('%s: 20 cards, at most 2 per name, legal', (_, d) => {
    const check = checkDeck(d)
    expect(check.errors).toEqual([])
    expect(check.size).toBe(20)
    expect(check.legal).toBe(true)
    for (const { copies } of deckRows(d)) expect(copies).toBeGreaterThanOrEqual(1)
    const ids = d.cards.map(([id]) => id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('core decks: one type matching their Energy, no ex, no Stadium, 12+ C2 cards', () => {
    const c2 = { 'grass-bellossom-golisopod': 13, 'fire-centiskorch-volcarona': 14, 'water-kingdra-wailord': 13, 'psychic-togekiss-hoopa': 14 }
    for (const d of CORE) {
      const check = checkDeck(d)
      expect(check.exCount, d.id).toBe(0)
      expect(check.stadiumCount, d.id).toBe(0)
      expect(check.c2Count, d.id).toBe(c2[d.id as keyof typeof c2])
      expect(check.c2Count).toBeGreaterThanOrEqual(C2_TASK_MIN)
      expect(d.energy).toEqual([ENERGY_VALUE[check.singleType!]])
    }
  })

  it('No-ex wall: no ex, no Stadium, Lightning only, under 12 C2 cards', () => {
    const check = checkDeck(deck('no-ex-oricorio-magnezone'))
    expect(check).toMatchObject({ exCount: 0, stadiumCount: 0, singleType: 'Lightning', c2Count: 0 })
  })

  it('C2 showcase: 14 C2 cards with ex, no Stadium, two types (so no type task)', () => {
    const check = checkDeck(deck('c2-lugia-piplup'))
    expect(check.c2Count).toBe(14)
    expect(check.exCount).toBe(4)
    expect(check.stadiumCount).toBe(0)
    expect(check.types.sort()).toEqual(['Colorless', 'Water'])
    expect(check.singleType).toBeNull()
  })

  it('flags 21 cards, 3 copies of a name, and a missing card id', () => {
    const big = checkDeck({ cards: [...deck('grass-bellossom-golisopod').cards, ['C2-003', 1]] })
    expect(big.legal).toBe(false)
    expect(big.errors).toContain('21 cards, not 20')
    expect(big.overLimit).toEqual(['Bellossom'])
    expect(() => checkDeck({ cards: [['XX-001', 2]] })).toThrow(/unknown card XX-001/)
  })

  it('a 2-copy limit counts printings of one name together', () => {
    const catalog = { ...MISSION_CARDS, 'C2-999': { ...MISSION_CARDS['C2-085'], id: 'C2-999' } }
    const check = checkDeck({ cards: [['C2-085', 2], ['C2-999', 1]] }, catalog)
    expect(check.overLimit).toEqual(['Canari'])
  })

  it('meetsTask: list conditions, and "no points" depends on play', () => {
    const grass = checkDeck(deck('grass-bellossom-golisopod'))
    const delphox = battle('mega-delphox-ex')
    expect(meetsTask(grass, delphox, 'typeOnly')).toBe(true)
    expect(meetsTask(grass, battle('lugia-ex'), 'typeOnly')).toBe(false)
    expect(meetsTask(grass, delphox, 'noEx')).toBe(true)
    expect(meetsTask(grass, delphox, 'noStadium')).toBe(true)
    expect(meetsTask(grass, delphox, 'c2Cards')).toBe(true)
    expect(meetsTask(grass, delphox, 'noPoints')).toBe('play')
    const illegal = { ...grass, legal: false }
    expect(meetsTask(illegal, delphox, 'noEx')).toBe(false)
  })
})

describe('coverage', () => {
  it('each core deck meets 4 tasks on its own battles: Fire and Water cover two bosses each', () => {
    const expected: Record<string, string[]> = {
      'grass-bellossom-golisopod': ['mega-delphox-ex'],
      'fire-centiskorch-volcarona': ['mega-starmie-ex', 'lugia-ex'],
      'water-kingdra-wailord': ['alolan-raichu', 'mega-eelektross-ex'],
      'psychic-togekiss-hoopa': ['galarian-perrserker-ex'],
    }
    for (const d of CORE) {
      const cov = deckCoverage(d)
      expect(cov.battles, d.id).toEqual(expected[d.id])
      // Plus no ex / no Stadium / 12+ C2 on the other battles: 4 per own battle + 3 per other.
      expect(cov.tasks, d.id).toHaveLength(4 * cov.battles.length + 3 * (6 - cov.battles.length))
    }
  })

  it('optimizers: No-ex wall meets no ex + no Stadium on all 6; C2 showcase meets 12+ C2 + no Stadium on all 6', () => {
    const wall = deckCoverage(deck('no-ex-oricorio-magnezone'))
    expect(wall.battles).toEqual([])
    expect(wall.tasks.sort()).toEqual(EXPERT_BATTLES.flatMap(b => [taskId(b.id, 'noEx'), taskId(b.id, 'noStadium')]).sort())
    const c2 = deckCoverage(deck('c2-lugia-piplup'))
    expect(c2.tasks.sort()).toEqual(EXPERT_BATTLES.flatMap(b => [taskId(b.id, 'c2Cards'), taskId(b.id, 'noStadium')]).sort())
  })

  it('one deck can’t meet every list condition; the 4 core decks can, and 4 is the minimum', () => {
    expect(minimumDeckCount()).toBe(4)
    for (const d of MISSION_DECKS) expect(coversAllListTasks([d]), d.id).toBe(false)
    expect(coversAllListTasks(CORE)).toBe(true)
    // Any 3 of the 4 leave a type task open.
    for (let i = 0; i < CORE.length; i++) expect(coversAllListTasks(CORE.filter((_, j) => j !== i))).toBe(false)
  })

  it('coverageMatrix lists every task, with "no points" open to play only', () => {
    const matrix = coverageMatrix()
    expect([...matrix.keys()]).toEqual([...ALL_TASK_IDS])
    expect(matrix.get('mega-delphox-ex:typeOnly')).toEqual(['grass-bellossom-golisopod'])
    expect(matrix.get('lugia-ex:typeOnly')).toEqual(['fire-centiskorch-volcarona'])
    expect(matrix.get('lugia-ex:c2Cards')!.sort()).toEqual(['c2-lugia-piplup', ...CORE.map(d => d.id)].sort())
    expect(matrix.get('lugia-ex:noEx')).not.toContain('c2-lugia-piplup')
    for (const b of EXPERT_BATTLES) expect(matrix.get(taskId(b.id, 'noPoints'))).toEqual([])
  })

  it('remaining and open tasks follow the checklist', () => {
    const fire = deck('fire-centiskorch-volcarona')
    expect(remainingTasks(new Set())).toHaveLength(30)
    // Fire: 5 on each of its 2 battles (with a 3–0 win) + 3 on the other 4.
    expect(openTasksFor(fire, new Set())).toHaveLength(5 * 2 + 3 * 4)
    const done = new Set(EXPERT_BATTLES.flatMap(b => TASK_KINDS.map(k => taskId(b.id, k))).filter(id => id.startsWith('lugia-ex:')))
    expect(remainingTasks(done)).toHaveLength(25)
    expect(openTasksFor(fire, done)).toHaveLength(5 + 3 * 4)
    expect(openTasksFor(fire, new Set(ALL_TASK_IDS))).toEqual([])
  })
})

describe('saved progress', () => {
  it('round-trips and drops unknown or malformed entries', () => {
    const done = new Set(['lugia-ex:noEx', 'alolan-raichu:typeOnly'])
    const raw = serializeProgress(done)
    expect(parseProgress(raw)).toEqual(done)
    expect(parseProgress(JSON.stringify({ done: ['lugia-ex:noEx', 'nope:noEx', 3] }))).toEqual(new Set(['lugia-ex:noEx']))
    expect(parseProgress(JSON.stringify(['lugia-ex:noPoints']))).toEqual(new Set(['lugia-ex:noPoints']))
    expect(parseProgress('{not json')).toEqual(new Set())
    expect(parseProgress(null)).toEqual(new Set())
    // Stable order: the battle and task order, not the click order.
    expect(JSON.parse(raw).done).toEqual(['alolan-raichu:typeOnly', 'lugia-ex:noEx'])
  })
})

describe('deck codes', () => {
  it.each(MISSION_DECKS.map(d => [d.id, d] as const))('%s: encodes, scans and decodes to the same 20 cards and Energy', (_, d) => {
    const payload = deckPayload(d)
    const read = scan(payload)
    expect(read?.data).toBe(payload)
    expect(read?.version).toBe(9) // the version the game prints
    const decoded = decodePayload(read!.data)
    expect(decoded.energyTypes).toEqual([...d.energy])
    expect(decoded.pokemonIds.length + decoded.trainerIds.length).toBe(20)
    const want = new Map<string, number>()
    for (const { card, copies } of deckRows(d)) {
      const e = entityFromImage(card.image)!
      const key = `${e.type}:${e.id}`
      want.set(key, (want.get(key) ?? 0) + copies)
    }
    const got = new Map<string, number>()
    for (const id of decoded.pokemonIds) got.set(`pokemon:${id}`, (got.get(`pokemon:${id}`) ?? 0) + 1)
    for (const id of decoded.trainerIds) got.set(`trainer:${id}`, (got.get(`trainer:${id}`) ?? 0) + 1)
    expect(got).toEqual(want)
  })

  it('rejects a card without a deck-code id', () => {
    const catalog = { ...MISSION_CARDS, 'X-1': { id: 'X-1', name: 'Odd', image: 'nope.webp', category: 'pokemon' as const, type: 'Grass' as const } }
    expect(() => deckPayload({ cards: [['X-1', 1]], energy: [1] }, catalog)).toThrow(/no deck-code id/)
  })

  it('names the saved image after the deck', () => {
    expect(deckQrFileName(deck('c2-lugia-piplup'))).toBe('step-up-c2-lugia-piplup-deck-code.png')
  })
})

describe('F2P cost', () => {
  const table = buildMissionCostTable(SITE)

  it('C2 cards count only in C2 printings; older Trainers in every printing; promos in none', () => {
    const lugia = printingIds(MISSION_CARDS['C2-079'], SITE)
    expect(lugia).toContain('C2-079')
    expect(lugia.every(id => id.startsWith('C2-'))).toBe(true)
    expect(printingIds(MISSION_CARDS['PROMO-A-007'], SITE)).toEqual([])
    const candy = printingIds(MISSION_CARDS['A3-144'], SITE)
    expect(candy).toContain('A3-144')
    expect(candy.every(id => SITE.find(c => c.id === id)?.name === 'Rare Candy')).toBe(true)
    // Magneton A1: only A1 printings, never another expansion's Magneton.
    expect(printingIds(MISSION_CARDS['A1-098'], SITE).every(id => id.startsWith('A1-'))).toBe(true)
  })

  it('every non-promo card can be pulled; the C2 cards from Legend of the Silver Ocean', () => {
    for (const card of Object.values(MISSION_CARDS)) {
      const entry = table.cards[card.id]
      expect(entry, card.id).toBeDefined()
      if (card.promo) expect(entry.options).toEqual([])
      else expect(entry.options.length, card.id).toBeGreaterThan(0)
      if (isC2(card)) expect(entry.options.map(o => o.set)).toEqual(['C2'])
    }
    expect(table.sets.C2.name).toBe('Legend of the Silver Ocean')
  })

  it.each(MISSION_DECKS.map(d => [d.id, d] as const))('%s: a finite pack count, promos free, nothing unpriced', (_, d) => {
    const { scratch, missing } = missionDeckCost(d, table, FREE)
    expect(missing).toBeNull()
    expect(scratch.totalCopies).toBe(20)
    expect(Number.isFinite(scratch.packs)).toBe(true)
    expect(scratch.packs).toBeGreaterThan(0)
    expect(scratch.p90).toBeGreaterThanOrEqual(scratch.packs)
    expect(scratch.notInPacks).toEqual([])
    for (const r of scratch.rows.filter(r => MISSION_CARDS[r.key].promo)) expect(r.need, r.key).toBe(0)
  })

  it('subtracts the free shop and mission copies', () => {
    const { scratch } = missionDeckCost(deck('no-ex-oricorio-magnezone'), table, FREE)
    const row = (id: string) => scratch.rows.find(r => r.key === id)!
    expect(row('PROMO-A-002')).toMatchObject({ copies: 2, free: 2, need: 0 })
    // Sabrina: 1 from the solo battle missions running until Jan 28 2027.
    expect(row('A1-225')).toMatchObject({ copies: 2, free: 1, need: 1 })
    // 4 + 2 + 2 promo copies + 1 Sabrina
    expect(scratch.freeCopies).toBe(7)
  })

  it('a tracked collection prices only what is missing', () => {
    const d = deck('fire-centiskorch-volcarona')
    const none = missionDeckCost(d, table, FREE, new Set())
    expect(none.missing!.packs).toBe(none.scratch.packs)
    const all = new Set(Object.values(table.cards).flatMap(c => c.ids))
    const full = missionDeckCost(d, table, FREE, all)
    expect(full.missing!.packs).toBe(0)
    expect(full.missingRows).toEqual([])
    // Only the Volcarona line missing: the C2 pack alone.
    const most = new Set([...all].filter(id => !table.cards['C2-010'].ids.includes(id) && !table.cards['C2-011'].ids.includes(id)))
    const some = missionDeckCost(d, table, FREE, most)
    expect(some.missingRows.map(r => [r.key, r.need])).toEqual([['C2-010', 2], ['C2-011', 2]])
    expect(some.missing!.sets.map(s => s.set)).toEqual(['C2'])
    expect(some.missing!.packs).toBeGreaterThan(0)
    expect(some.missing!.packs).toBeLessThan(none.scratch.packs)
  })
})

describe('C2 rental decks', () => {
  it('match what the page says: Lugia ex, Mega Delphox ex and Grimsley, Dec 16 2026 – Jan 28 2027 00:59 UTC', () => {
    const c2 = FREE_CARDS.rentals.filter(r => r.set === 'C2')
    expect(c2.map(r => r.deck)).toEqual(['Lugia ex Deck', 'Mega Delphox ex Deck', 'Grimsley Deck'])
    for (const r of c2) {
      expect(r.start).toBe('2026-12-16T01:00:00Z')
      // Jan 28 00:59 UTC = Jan 27, 7:59 PM ET
      expect(r.end).toBe('2027-01-28T00:59:00Z')
    }
  })
})
