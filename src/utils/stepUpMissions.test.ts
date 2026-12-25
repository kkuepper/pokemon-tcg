import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import jsQR from 'jsqr'
import {
  ADVANCED_BATTLES,
  BEST_DECKS,
  C2_TASK_MIN,
  CUSTOM_DECK_LABEL,
  ENERGY_VALUE,
  EXPERT_BATTLES,
  MISSION_CARDS,
  MISSION_DECKS,
  SHARED_TASK_TEXT,
  START_MIN_RATE,
  START_STEPS,
  TASK_KINDS,
  typeOnlyTaskText,
  type MissionDeck,
  type TaskKind,
} from '../data/stepUpMissions'
import type { Card } from '../types/card'
import { decodePayload } from '../vendor/tcgp-deck-qr/payload.js'
import { createQrMatrix, entityFromImage } from '../vendor/tcgp-deck-qr/qr.js'
import { liveFreeCards } from './deckCost'
import { FREE_CARDS } from './metaDecksMeta'
import {
  ALL_TASK_IDS,
  alsoClears,
  bestPick,
  buildMissionCostTable,
  cardPath,
  checkDeck,
  deckPayload,
  deckQrFileName,
  deckRows,
  isC2,
  isEx,
  meetsTask,
  missionDeck,
  missionDeckCost,
  nextStartStep,
  openOutsideStartPath,
  openStepTargets,
  parseProgress,
  parseTaskId,
  printingIds,
  remainingTasks,
  serializeProgress,
  stepTargetIds,
  triesLabel,
} from './stepUpMissions'

const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T
interface DbCard { set: string; number: number; name: string; image: string }
interface ExtraCard { set: string; number: number; element?: string; type?: string }
const SITE = json<Card[]>('../../public/cards.json')
const DB = json<DbCard[]>('../../node_modules/pokemon-tcg-pocket-database/dist/cards.json')
const EXTRA = json<ExtraCard[]>('../../node_modules/pokemon-tcg-pocket-database/dist/cards.extra.json')

/** The last full simulation (tools/deckgym-core/README.md): percent per "deck:boss". */
const SIM = json<{ rates: Record<string, { games: number; win: number; shutout: number }> }>('../../tools/deckgym-core/results/step-up-c2.json')
const simRate = (deckId: string, battleId: string, kind: TaskKind) =>
  SIM.rates[`${deckId}:${battleId}`]?.[kind === 'noPoints' ? 'shutout' : 'win']

const deck = (id: string): MissionDeck => {
  const d = MISSION_DECKS.find(x => x.id === id)
  if (!d) throw new Error(id)
  return d
}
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

  it('labels every deck honestly', () => {
    expect(CUSTOM_DECK_LABEL).toBe('Simulator-tested mission deck')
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

  it('the Stadiums are flagged: Fragrant Forest, Rainbow Cave, Soothing Shore and Sunken Temple, and only they', () => {
    const stadiums = Object.values(MISSION_CARDS).filter(c => c.stadium)
    expect(stadiums.map(c => [c.id, c.name]).sort()).toEqual([
      ['B3-153', 'Fragrant Forest'], ['B4-154', 'Soothing Shore'], ['B4-155', 'Rainbow Cave'], ['C2-088', 'Sunken Temple'],
    ])
    for (const c of stadiums) expect(c.category).toBe('trainer')
  })

  it('every card a deck uses is in MISSION_CARDS, and every mission card is used', () => {
    const used = new Set(MISSION_DECKS.flatMap(d => d.cards.map(([id]) => id)))
    for (const id of used) expect(MISSION_CARDS[id], id).toBeDefined()
    expect([...used].sort()).toEqual(Object.keys(MISSION_CARDS).sort())
  })

  it('ex and C2 flags come from the name and the printing', () => {
    expect(isEx(MISSION_CARDS['C2-021'])).toBe(true)
    expect(isEx(MISSION_CARDS['B4-011'])).toBe(true)
    expect(isEx(MISSION_CARDS['B4-058'])).toBe(false)
    expect(isEx({ category: 'trainer', name: 'Rex' })).toBe(false)
    expect(isC2(MISSION_CARDS['C2-085'])).toBe(true)
    expect(isC2(MISSION_CARDS['A3-144'])).toBe(false)
    // An older printing of a reprinted card isn't a C2 card.
    expect(isC2({ id: 'A1-098' })).toBe(false)
  })
})

describe('deck legality and mission rules', () => {
  it('has 17 decks: the 7 starting decks in order, then 10 mission decks', () => {
    expect(MISSION_DECKS).toHaveLength(17)
    expect(new Set(MISSION_DECKS.map(d => d.id)).size).toBe(17)
    expect(MISSION_DECKS.filter(d => d.role === 'start').map(d => d.id)).toEqual(START_STEPS.map(s => s.deck))
    // The old budget core decks and the Lugia ex & Piplup ex deck are gone.
    for (const id of ['grass-bellossom-golisopod', 'fire-centiskorch-volcarona', 'water-kingdra-wailord', 'psychic-togekiss-hoopa', 'c2-lugia-piplup']) {
      expect(MISSION_DECKS.some(d => d.id === id), id).toBe(false)
    }
  })

  it('every deck is used: a starting step or the best deck for a mission', () => {
    const used = new Set([...START_STEPS.map(s => s.deck), ...Object.values(BEST_DECKS).flatMap(b => Object.values(b).map(p => p.deck))])
    expect([...used].sort()).toEqual(MISSION_DECKS.map(d => d.id).sort())
  })

  it('single-type decks play their Energy; the rest play the Energy of their attackers', () => {
    const MIXED: Record<string, 'Darkness' | 'Fighting' | 'Lightning' | 'Water'> = {
      'mega-sableye-indeedee': 'Darkness', // Psychic Indeedee ex only heals
      'c2-whiscash-pidgeot': 'Fighting', // Colorless Pidgeot
      'dedenne-indeedee': 'Lightning', // Psychic Indeedee ex only heals and holds a Tool
      'c2-suicune-lugia': 'Water', // Colorless Lugia ex
      'c2-mega-starmie-lugia': 'Water', // Colorless Lugia ex; Relicanth attacks for any Energy
    }
    for (const d of MISSION_DECKS) {
      const check = checkDeck(d)
      const type = check.singleType ?? MIXED[d.id]
      expect(type, d.id).toBeDefined()
      expect(d.energy, d.id).toEqual([ENERGY_VALUE[type!]])
      // The mixed decks still have attackers of the Energy they play.
      expect(check.types, d.id).toContain(type)
    }
    expect(MISSION_DECKS.filter(d => !checkDeck(d).singleType).map(d => d.id).sort()).toEqual(Object.keys(MIXED).sort())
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

  it('deck facts match the summaries: type, ex, Stadium and Silver Ocean card counts', () => {
    const facts: Record<string, { singleType: string | null; exCount: number; stadiumCount: number; c2Count: number }> = {
      'oricorio-heliolisk': { singleType: 'Lightning', exCount: 0, stadiumCount: 0, c2Count: 0 },
      'oricorio-eelektross': { singleType: 'Lightning', exCount: 0, stadiumCount: 0, c2Count: 0 },
      'mega-sableye-indeedee': { singleType: null, exCount: 4, stadiumCount: 0, c2Count: 0 },
      'mega-sharpedo-sabrina': { singleType: 'Water', exCount: 3, stadiumCount: 0, c2Count: 0 },
      'mega-gardevoir-indeedee': { singleType: 'Psychic', exCount: 4, stadiumCount: 0, c2Count: 0 },
      'baxcalibur-suicune-chien-pao': { singleType: 'Water', exCount: 3, stadiumCount: 1, c2Count: 0 },
      'c2-whiscash-pidgeot': { singleType: null, exCount: 0, stadiumCount: 0, c2Count: 12 },
      'mega-manectric-nostadium': { singleType: 'Lightning', exCount: 2, stadiumCount: 0, c2Count: 0 },
      'vespiquen-shuckle': { singleType: 'Grass', exCount: 5, stadiumCount: 2, c2Count: 0 },
      'mega-blaziken-charizard': { singleType: 'Fire', exCount: 2, stadiumCount: 0, c2Count: 0 },
      'entei-charizard': { singleType: 'Fire', exCount: 2, stadiumCount: 1, c2Count: 0 },
      'vanilluxe': { singleType: 'Water', exCount: 0, stadiumCount: 1, c2Count: 0 },
      'dedenne-indeedee': { singleType: null, exCount: 3, stadiumCount: 0, c2Count: 0 },
      'c2-suicune-lugia': { singleType: null, exCount: 5, stadiumCount: 2, c2Count: 12 },
      'c2-mega-eelektross': { singleType: 'Lightning', exCount: 2, stadiumCount: 0, c2Count: 12 },
      'c2-whiscash': { singleType: 'Fighting', exCount: 0, stadiumCount: 2, c2Count: 12 },
      'c2-mega-starmie-lugia': { singleType: null, exCount: 4, stadiumCount: 0, c2Count: 12 },
    }
    expect(Object.keys(facts).sort()).toEqual(MISSION_DECKS.map(d => d.id).sort())
    for (const d of MISSION_DECKS) expect(checkDeck(d), d.id).toMatchObject(facts[d.id])
  })

  it('copies the alternate printings the lists use', () => {
    for (const id of ['mega-manectric-nostadium']) {
      const ids = deck(id).cards.map(([c]) => c)
      expect(ids, id).toContain('A2b-111')
      expect(ids, id).toContain('A4b-373')
      expect(ids, id).not.toContain('PROMO-A-005')
    }
  })

  it('flags 21 cards, 3 copies of a name, and a missing card id', () => {
    const big = checkDeck({ cards: [...deck('oricorio-heliolisk').cards, ['A3-066', 1]] })
    expect(big.legal).toBe(false)
    expect(big.errors).toContain('21 cards, not 20')
    expect(big.overLimit).toEqual(['Oricorio'])
    expect(() => checkDeck({ cards: [['XX-001', 2]] })).toThrow(/unknown card XX-001/)
  })

  it('a 2-copy limit counts printings of one name together', () => {
    const catalog = { ...MISSION_CARDS, 'C2-999': { ...MISSION_CARDS['C2-085'], id: 'C2-999' } }
    const check = checkDeck({ cards: [['C2-085', 2], ['C2-999', 1]] }, catalog)
    expect(check.overLimit).toEqual(['Canari'])
  })

  it('meetsTask: list conditions, and "no points" depends on play', () => {
    const grass = checkDeck(deck('vespiquen-shuckle'))
    const delphox = battle('mega-delphox-ex')
    expect(meetsTask(grass, delphox, 'typeOnly')).toBe(true)
    expect(meetsTask(grass, battle('lugia-ex'), 'typeOnly')).toBe(false)
    expect(meetsTask(grass, delphox, 'noEx')).toBe(false)
    expect(meetsTask(grass, delphox, 'noStadium')).toBe(false)
    expect(meetsTask(grass, delphox, 'c2Cards')).toBe(false)
    expect(meetsTask(grass, delphox, 'noPoints')).toBe('play')
    const c2 = checkDeck(deck('c2-whiscash'))
    expect(meetsTask(c2, delphox, 'c2Cards')).toBe(true)
    expect(meetsTask(c2, delphox, 'noStadium')).toBe(false)
    expect(meetsTask(c2, delphox, 'noEx')).toBe(true)
    const illegal = { ...c2, legal: false }
    expect(meetsTask(illegal, delphox, 'noEx')).toBe(false)
  })
})

describe('best deck per mission', () => {
  it('all 30 missions have a recommended deck, shown at its simulated rate', () => {
    expect(Object.keys(BEST_DECKS)).toEqual(EXPERT_BATTLES.map(b => b.id))
    for (const b of EXPERT_BATTLES) {
      expect(Object.keys(BEST_DECKS[b.id]).sort()).toEqual([...TASK_KINDS].sort())
      for (const k of TASK_KINDS) {
        const pick = bestPick(b.id, k)
        expect(pick.rate, `${b.id}:${k}`).toBe(Math.round(simRate(pick.deck, b.id, k)))
      }
    }
    expect(() => bestPick('nope', 'noEx')).toThrow(/no best deck/)
  })

  it.each(ALL_TASK_IDS.map(id => [id] as const))('%s: no other deck on the page is clearly better', (id) => {
    const { battle: battleId, kind } = parseTaskId(id)!
    const mine = simRate(bestPick(battleId, kind).deck, battleId, kind)
    for (const d of MISSION_DECKS.filter(d => meetsTask(checkDeck(d), battle(battleId), kind))) {
      const rate = simRate(d.id, battleId, kind)
      if (rate === undefined) continue // dropped after the first, short round
      const games = SIM.rates[`${d.id}:${battleId}`].games
      const noise = 1.96 * Math.sqrt((rate * (100 - rate) + mine * (100 - mine)) / games)
      expect(rate - mine, d.id).toBeLessThanOrEqual(noise)
    }
  })

  it.each(ALL_TASK_IDS.map(id => [id] as const))('%s: the recommended deck is legal and meets the mission’s condition', (id) => {
    const t = parseTaskId(id)!
    const pick = bestPick(t.battle, t.kind)
    const check = checkDeck(missionDeck(pick.deck))
    expect(check.legal).toBe(true)
    expect(meetsTask(check, battle(t.battle), t.kind)).toBe(t.kind === 'noPoints' ? 'play' : true)
    expect(Number.isInteger(pick.rate)).toBe(true)
    expect(pick.rate).toBeGreaterThanOrEqual(0)
    expect(pick.rate).toBeLessThanOrEqual(100)
  })

  it('five lists cover the 12+ C2 missions', () => {
    expect(EXPERT_BATTLES.map(b => bestPick(b.id, 'c2Cards').deck)).toEqual([
      'c2-suicune-lugia', 'c2-mega-eelektross', 'c2-whiscash-pidgeot', 'c2-whiscash', 'c2-mega-starmie-lugia', 'c2-suicune-lugia',
    ])
    for (const b of EXPERT_BATTLES) expect(checkDeck(deck(bestPick(b.id, 'c2Cards').deck)).c2Count).toBeGreaterThanOrEqual(C2_TASK_MIN)
  })

  it('tries labels follow the rate bands', () => {
    expect(triesLabel(94)).toBe('Usually clears in 1–2 tries.')
    expect(triesLabel(70)).toBe('Usually clears in 1–2 tries.')
    expect(triesLabel(69)).toBe('Usually clears in about 2 tries.')
    expect(triesLabel(60)).toBe('Usually clears in about 2 tries.')
    expect(triesLabel(59)).toBe('One of the hardest missions, so expect several tries.')
    expect(triesLabel(27)).toBe('One of the hardest missions, so expect several tries.')
  })

  it('also clears: list tasks the deck meets on the same boss, and No points only for that boss’s No points pick', () => {
    // Oricorio & Heliolisk for Delphox No ex also meets No Stadium; Delphox's No points pick is another deck.
    expect(alsoClears('mega-delphox-ex', 'noEx', new Set())).toEqual(['noStadium'])
    // Delphox No points: the Mega Sharpedo ex deck is also its No Stadium pick.
    expect(alsoClears('mega-delphox-ex', 'noPoints', new Set())).toEqual(['noStadium'])
    // Perrserker No Stadium: the Mega Sableye ex deck is also Perrserker's No points pick.
    expect(alsoClears('galarian-perrserker-ex', 'noStadium', new Set())).toEqual(['noPoints'])
    // Ticked missions drop out.
    expect(alsoClears('mega-delphox-ex', 'noEx', new Set(['mega-delphox-ex:noStadium']))).toEqual([])
    // Lugia Fire only: Entei ex & Charizard has ex and Rainbow Cave, so nothing else on Lugia.
    expect(alsoClears('lugia-ex', 'typeOnly', new Set())).toEqual([])
    // Eelektross 12+ C2 cards: C2 Whiscash has no ex, but it has a Stadium.
    expect(alsoClears('mega-eelektross-ex', 'c2Cards', new Set())).toEqual(['noEx'])
    expect(alsoClears('nope', 'noEx', new Set())).toEqual([])
  })
})

describe('starting path', () => {
  it('7 steps in order that clear exactly the 18 missions with a best deck at ≥75%', () => {
    expect(START_STEPS.map(s => [s.step, s.deck, s.targets.length])).toEqual([
      [1, 'oricorio-heliolisk', 10],
      [2, 'oricorio-eelektross', 2],
      [3, 'mega-sableye-indeedee', 2],
      [4, 'mega-sharpedo-sabrina', 1],
      [5, 'mega-gardevoir-indeedee', 1],
      [6, 'baxcalibur-suicune-chien-pao', 1],
      [7, 'c2-whiscash-pidgeot', 1],
    ])
    const targets = START_STEPS.flatMap(stepTargetIds)
    expect(targets).toHaveLength(18)
    const eligible = ALL_TASK_IDS.filter(id => {
      const t = parseTaskId(id)!
      return bestPick(t.battle, t.kind).rate >= START_MIN_RATE
    })
    expect([...targets].sort()).toEqual([...eligible].sort())
  })

  it.each(START_STEPS.map(s => [s.step, s] as const))('step %s: the deck is legal and meets every target’s condition', (_, s) => {
    const check = checkDeck(missionDeck(s.deck))
    expect(check.legal).toBe(true)
    for (const t of s.targets) {
      expect(meetsTask(check, battle(t.battle), t.kind), `${t.battle}:${t.kind}`).toBe(t.kind === 'noPoints' ? 'play' : true)
      expect(t.rate, `${t.battle}:${t.kind}`).toBe(Math.round(simRate(s.deck, t.battle, t.kind)))
      expect(t.rate).toBeGreaterThanOrEqual(START_MIN_RATE)
      expect(t.rate).toBeLessThanOrEqual(100)
      // A step's rate is never above the best deck's for that mission.
      expect(t.rate).toBeLessThanOrEqual(bestPick(t.battle, t.kind).rate)
    }
  })

  it('the next step follows the checklist; the rest are done one by one', () => {
    expect(nextStartStep(new Set())?.step).toBe(1)
    const step1 = new Set(stepTargetIds(START_STEPS[0]))
    expect(nextStartStep(step1)?.step).toBe(2)
    // One open target is enough to keep a step "next".
    const most = new Set([...step1].filter(id => id !== 'alolan-raichu:noStadium'))
    expect(nextStartStep(most)?.step).toBe(1)
    expect(openStepTargets(START_STEPS[0], most)).toEqual(['alolan-raichu:noStadium'])
    // Skipped ahead: step 2 done but not step 1 → still step 1.
    expect(nextStartStep(new Set(stepTargetIds(START_STEPS[1])))?.step).toBe(1)
    const path = new Set(START_STEPS.flatMap(stepTargetIds))
    expect(nextStartStep(path)).toBeNull()
    expect(openOutsideStartPath(new Set())).toHaveLength(12)
    expect(openOutsideStartPath(path)).toEqual(remainingTasks(path))
    expect(openOutsideStartPath(new Set(ALL_TASK_IDS))).toEqual([])
  })

  it('task ids parse back; anything else is null', () => {
    expect(parseTaskId('lugia-ex:noPoints')).toEqual({ battle: 'lugia-ex', kind: 'noPoints' })
    expect(parseTaskId('lugia-ex:nope')).toBeNull()
    expect(parseTaskId('')).toBeNull()
    expect(remainingTasks(new Set())).toHaveLength(30)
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
    expect(deckQrFileName(deck('oricorio-heliolisk'))).toBe('step-up-oricorio-heliolisk-deck-code.png')
  })
})

describe('F2P cost', () => {
  const table = buildMissionCostTable(SITE)

  it('C2 cards count only in C2 printings; older Trainers in every printing; promos in none', () => {
    const whiscash = printingIds(MISSION_CARDS['C2-054'], SITE)
    expect(whiscash).toContain('C2-054')
    expect(whiscash.every(id => id.startsWith('C2-'))).toBe(true)
    expect(printingIds(MISSION_CARDS['PROMO-A-007'], SITE)).toEqual([])
    const candy = printingIds(MISSION_CARDS['A3-144'], SITE)
    expect(candy).toContain('A3-144')
    expect(candy.every(id => SITE.find(c => c.id === id)?.name === 'Rare Candy')).toBe(true)
    // Eelektross B4: only B4 printings, never another expansion's card of that line.
    expect(printingIds(MISSION_CARDS['B4-058'], SITE)).toContain('B4-058')
    expect(printingIds(MISSION_CARDS['B4-058'], SITE).every(id => id.startsWith('B4-'))).toBe(true)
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
    const { scratch } = missionDeckCost(deck('oricorio-eelektross'), table, FREE)
    const row = (id: string) => scratch.rows.find(r => r.key === id)!
    expect(row('PROMO-A-005')).toMatchObject({ copies: 2, free: 2, need: 0 })
    // Sabrina: 1 from the solo battle missions running until Jan 28 2027.
    expect(row('A1-225')).toMatchObject({ copies: 2, free: 1, need: 1 })
    expect(row('A3-144')).toMatchObject({ copies: 2, free: 1, need: 1 })
    // 2 + 2 promo copies + 1 Sabrina + 1 Rare Candy
    expect(scratch.freeCopies).toBe(6)
  })

  it('a tracked collection prices only what is missing', () => {
    const d = deck('c2-whiscash-pidgeot')
    const none = missionDeckCost(d, table, FREE, new Set())
    expect(none.missing!.packs).toBe(none.scratch.packs)
    const all = new Set(Object.values(table.cards).flatMap(c => c.ids))
    const full = missionDeckCost(d, table, FREE, all)
    expect(full.missing!.packs).toBe(0)
    expect(full.missingRows).toEqual([])
    // Only the Barboach and Whiscash missing: the C2 pack alone.
    const most = new Set([...all].filter(id => !table.cards['C2-053'].ids.includes(id) && !table.cards['C2-054'].ids.includes(id)))
    const some = missionDeckCost(d, table, FREE, most)
    expect(some.missingRows.map(r => [r.key, r.need])).toEqual([['C2-053', 2], ['C2-054', 2]])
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
