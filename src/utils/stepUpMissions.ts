// Pure helpers for /step-up-missions (src/views/StepUpMissionsView.vue):
// mission-rule checks for a deck, the in-game deck code, the F2P cost (same
// model as the meta decks, src/utils/deckCost.ts), task coverage and the
// saved progress checklist. Data: src/data/stepUpMissions.ts.
import {
  C2_TASK_MIN,
  EVENT_SET,
  EXPERT_BATTLES,
  MISSION_CARDS,
  MISSION_DECKS,
  TASK_KINDS,
  type ExpertBattle,
  type MissionCard,
  type MissionDeck,
  type PokemonType,
  type TaskKind,
} from '../data/stepUpMissions'
import type { Card } from '../types/card'
import { encodePayload } from '../vendor/tcgp-deck-qr/payload.js'
import { entityFromImage } from '../vendor/tcgp-deck-qr/qr.js'
import { deckCost, normName, type BuildListEntry, type CostOption, type CostTable, type DeckCost, type FreeCardEntry } from './deckCost'
import { cardToSlug } from './slug'

export const DECK_SIZE = 20
export const MAX_COPIES = 2

// ---------------------------------------------------------------------------
// Cards

export interface DeckRow {
  card: MissionCard
  copies: number
}

/** A deck's rows with their cards; throws on an id missing from MISSION_CARDS (a data typo). */
export function deckRows(deck: Pick<MissionDeck, 'cards'>, catalog: Record<string, MissionCard> = MISSION_CARDS): DeckRow[] {
  return deck.cards.map(([id, copies]) => {
    const card = catalog[id]
    if (!card) throw new Error(`stepUpMissions: unknown card ${id}`)
    return { card, copies }
  })
}

export function isEx(card: Pick<MissionCard, 'category' | 'name'>): boolean {
  return card.category === 'pokemon' && /\bex$/.test(card.name.trim())
}

/** The Legend of the Silver Ocean printing (older printings of a reprint don't count). */
export function isC2(card: Pick<MissionCard, 'id'>): boolean {
  return card.id.startsWith(`${EVENT_SET}-`)
}

/** Card odds page for cards this site has (not the Promo-A shop cards). */
export function cardPath(card: MissionCard): string | null {
  return card.promo ? null : `/${cardToSlug(card)}`
}

// ---------------------------------------------------------------------------
// Rule checks

export interface DeckCheck {
  size: number
  /** Names with more than 2 copies. */
  overLimit: string[]
  /** Distinct Pokémon types. */
  types: PokemonType[]
  /** The deck's only Pokémon type; null when it has several (or none). */
  singleType: PokemonType | null
  exCount: number
  stadiumCount: number
  c2Count: number
  /** 20 cards, at most 2 per name, at least one Pokémon. */
  legal: boolean
  errors: string[]
}

/**
 * Deck-building checks: 20 cards, at most 2 copies of a name (printings of
 * one card share the limit), plus what the mission tasks look at.
 */
export function checkDeck(deck: Pick<MissionDeck, 'cards'>, catalog: Record<string, MissionCard> = MISSION_CARDS): DeckCheck {
  const rows = deckRows(deck, catalog)
  const size = rows.reduce((s, r) => s + r.copies, 0)
  const byName = new Map<string, number>()
  for (const r of rows) byName.set(normName(r.card.name), (byName.get(normName(r.card.name)) ?? 0) + r.copies)
  const overLimit = rows
    .map(r => r.card.name)
    .filter((name, i, all) => all.indexOf(name) === i && (byName.get(normName(name)) ?? 0) > MAX_COPIES)
  const types = [...new Set(rows.filter(r => r.card.category === 'pokemon').map(r => r.card.type!))]
  const count = (pred: (c: MissionCard) => boolean) => rows.filter(r => pred(r.card)).reduce((s, r) => s + r.copies, 0)
  const pokemon = count(c => c.category === 'pokemon')
  const errors: string[] = []
  if (size !== DECK_SIZE) errors.push(`${size} cards, not ${DECK_SIZE}`)
  for (const name of overLimit) errors.push(`more than ${MAX_COPIES} ${name}`)
  if (pokemon === 0) errors.push('no Pokémon')
  if (rows.some(r => r.copies < 1 || !Number.isInteger(r.copies))) errors.push('a row has no copies')
  return {
    size,
    overLimit,
    types,
    singleType: types.length === 1 ? types[0] : null,
    exCount: count(isEx),
    stadiumCount: count(c => !!c.stadium),
    c2Count: count(isC2),
    legal: errors.length === 0,
    errors,
  }
}

/**
 * Whether a deck meets a task's deck-building condition. "No points" depends
 * on how the battle goes, not on the deck: 'play'.
 */
export function meetsTask(check: DeckCheck, battle: ExpertBattle, kind: TaskKind): boolean | 'play' {
  if (!check.legal) return false
  switch (kind) {
    case 'typeOnly': return check.singleType === battle.requiredType
    case 'noEx': return check.exCount === 0
    case 'noStadium': return check.stadiumCount === 0
    case 'c2Cards': return check.c2Count >= C2_TASK_MIN
    case 'noPoints': return 'play'
  }
}

// ---------------------------------------------------------------------------
// Tasks and coverage

/** "mega-delphox-ex:noEx" */
export type TaskId = string

export function taskId(battleId: string, kind: TaskKind): TaskId {
  return `${battleId}:${kind}`
}

export const ALL_TASK_IDS: readonly TaskId[] = EXPERT_BATTLES.flatMap(b => TASK_KINDS.map(k => taskId(b.id, k)))

export interface DeckCoverage {
  deckId: string
  /** Tasks the deck's list meets (a win with it clears them). */
  tasks: TaskId[]
  /** Battles where the deck meets every task but "no points": up to 5 tasks with a 3–0 win. */
  battles: string[]
}

export function deckCoverage(deck: MissionDeck, battles: readonly ExpertBattle[] = EXPERT_BATTLES): DeckCoverage {
  const check = checkDeck(deck)
  const tasks: TaskId[] = []
  const covered: string[] = []
  for (const b of battles) {
    let all = true
    for (const k of TASK_KINDS) {
      const met = meetsTask(check, b, k)
      if (met === true) tasks.push(taskId(b.id, k))
      else if (met === false) all = false
    }
    if (all) covered.push(b.id)
  }
  return { deckId: deck.id, tasks, battles: covered }
}

/** Task id → the decks whose list meets it ("no points" is open to every deck). */
export function coverageMatrix(decks: readonly MissionDeck[] = MISSION_DECKS): Map<TaskId, string[]> {
  const matrix = new Map<TaskId, string[]>(ALL_TASK_IDS.map(id => [id, []]))
  for (const d of decks) for (const t of deckCoverage(d).tasks) matrix.get(t)?.push(d.id)
  return matrix
}

/** Fewest decks that meet every list condition: one per type the battles ask for. */
export function minimumDeckCount(battles: readonly ExpertBattle[] = EXPERT_BATTLES): number {
  return new Set(battles.map(b => b.requiredType)).size
}

/** Whether the given decks meet every list condition of every battle (all but "no points"). */
export function coversAllListTasks(decks: readonly MissionDeck[], battles: readonly ExpertBattle[] = EXPERT_BATTLES): boolean {
  const matrix = coverageMatrix(decks)
  return battles.every(b => TASK_KINDS.every(k => k === 'noPoints' || (matrix.get(taskId(b.id, k))?.length ?? 0) > 0))
}

export function remainingTasks(done: ReadonlySet<TaskId>): TaskId[] {
  return ALL_TASK_IDS.filter(id => !done.has(id))
}

/**
 * Open tasks a deck can still clear: tasks its list meets, plus "no points"
 * on the battles where it meets the type task (a 3–0 win with it).
 */
export function openTasksFor(deck: MissionDeck, done: ReadonlySet<TaskId>): TaskId[] {
  const cov = deckCoverage(deck)
  const ids = [...cov.tasks, ...cov.battles.map(b => taskId(b, 'noPoints'))]
  return ALL_TASK_IDS.filter(id => ids.includes(id) && !done.has(id))
}

// ---------------------------------------------------------------------------
// Saved progress (localStorage)

export const PROGRESS_STORAGE_KEY = 'ptcgp-step-up-missions-c2'

/** Stored progress → known task ids only (old or edited storage can't add unknown ones). */
export function parseProgress(raw: string | null | undefined): Set<TaskId> {
  if (!raw) return new Set()
  try {
    const data = JSON.parse(raw)
    const list = Array.isArray(data) ? data : Array.isArray(data?.done) ? data.done : []
    const known = new Set(ALL_TASK_IDS)
    return new Set(list.filter((id: unknown): id is string => typeof id === 'string' && known.has(id)))
  } catch {
    return new Set()
  }
}

export function serializeProgress(done: ReadonlySet<TaskId>): string {
  return JSON.stringify({ v: 1, done: ALL_TASK_IDS.filter(id => done.has(id)) })
}

// ---------------------------------------------------------------------------
// Deck code

/** Deck code payload (Build New › Scan Code); throws if a card has no game id. */
export function deckPayload(deck: Pick<MissionDeck, 'cards' | 'energy'>, catalog: Record<string, MissionCard> = MISSION_CARDS): string {
  const pokemonIds: number[] = []
  const trainerIds: number[] = []
  for (const { card, copies } of deckRows(deck, catalog)) {
    const entity = entityFromImage(card.image)
    if (!entity) throw new Error(`stepUpMissions: no deck-code id for ${card.id} (${card.image})`)
    if (entity.type !== card.category) throw new Error(`stepUpMissions: ${card.id} is a ${entity.type}, listed as ${card.category}`)
    const into = entity.type === 'pokemon' ? pokemonIds : trainerIds
    for (let i = 0; i < copies; i++) into.push(entity.id)
  }
  return encodePayload({ pokemonIds, trainerIds, energyTypes: [...deck.energy] })
}

export function deckQrFileName(deck: Pick<MissionDeck, 'id'>): string {
  return `step-up-${deck.id}-deck-code.png`
}

// ---------------------------------------------------------------------------
// F2P cost

/** In a booster: has a pull rate and isn't a mission-only printing (as scripts/metaDeckSummary.js). */
function inBooster(c: Card): boolean {
  return !c.obtainable && c.perPackRate > 0
}

/**
 * The printings that count as a deck card: a Silver Ocean card only in its
 * C2 printings (the mission counts the expansion), another Pokémon in its
 * expansion's same-name printings, another Trainer in every printing.
 */
export function printingIds(card: MissionCard, cards: readonly Card[]): string[] {
  if (card.promo) return []
  const name = normName(card.name)
  const set = card.id.slice(0, card.id.lastIndexOf('-'))
  const sameName = cards.filter(c => normName(c.name) === name)
  const pool = card.category === 'trainer' && !isC2(card) ? sameName : sameName.filter(c => c.set === set)
  return [...new Set([card.id, ...pool.map(c => c.id)])].sort()
}

/**
 * The cost table deckCost() prices (same shape as meta-decks-summary.json's):
 * one entry per mission card, one option per expansion it can be pulled in.
 */
export function buildMissionCostTable(cards: readonly Card[], catalog: Record<string, MissionCard> = MISSION_CARDS): CostTable {
  const packsPerSet = new Map<string, Set<string>>()
  const byId = new Map<string, Card[]>()
  for (const c of cards) {
    if (!byId.has(c.id)) byId.set(c.id, [])
    byId.get(c.id)!.push(c)
    if (inBooster(c)) {
      if (!packsPerSet.has(c.set)) packsPerSet.set(c.set, new Set())
      packsPerSet.get(c.set)!.add(c.pack ?? '')
    }
  }
  const packLabel = (c: Card) => {
    const multi = (packsPerSet.get(c.set)?.size ?? 0) > 1
    const pack = (c.pack ?? '').startsWith(`${c.setName} `) ? c.pack.slice(c.setName.length + 1) : (c.pack ?? '')
    return multi && pack ? `${c.setName} — ${pack}` : c.setName
  }
  const table: CostTable = { cards: {}, packs: {}, sets: {} }
  for (const card of Object.values(catalog)) {
    const ids = printingIds(card, cards)
    const bySet = new Map<string, { rarities: Set<Card['rarity']>; miss: Map<string, number> }>()
    for (const id of ids) {
      for (const c of byId.get(id) ?? []) {
        if (!inBooster(c)) continue
        if (!bySet.has(c.set)) bySet.set(c.set, { rarities: new Set(), miss: new Map() })
        const o = bySet.get(c.set)!
        o.rarities.add(c.rarity)
        const key = `${c.set}|${c.pack ?? ''}`
        o.miss.set(key, (o.miss.get(key) ?? 1) * (1 - c.perPackRate))
        table.packs[key] = packLabel(c)
        if (!table.sets[c.set]) table.sets[c.set] = { name: c.setName }
        if (c.ratesEstimated) table.sets[c.set].estimated = true
      }
    }
    const options: CostOption[] = [...bySet.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([set, o]) => ({
        set,
        rarities: [...o.rarities].sort(),
        packs: [...o.miss.entries()]
          .map(([key, miss]): [string, number] => [key, Number((1 - miss).toPrecision(6))])
          .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
      }))
    table.cards[card.id] = { name: card.name, category: card.category, ids, options }
  }
  return table
}

export function buildList(deck: Pick<MissionDeck, 'cards'>): BuildListEntry[] {
  return deck.cards.map(([id, copies]) => [id, copies])
}

export interface MissionDeckCost {
  /** From scratch (free cards subtracted). */
  scratch: DeckCost
  /** With the tracked collection; null when none was given. */
  missing: DeckCost | null
  /** Rows still missing after tracked and free cards (missing cost only). */
  missingRows: DeckCost['rows']
}

/**
 * Packs to open for a deck: from scratch, and (when `owned` is given) for
 * only what the tracked collection is missing. Free cards (shop, missions)
 * are subtracted in both.
 */
export function missionDeckCost(
  deck: Pick<MissionDeck, 'cards'>,
  table: CostTable,
  free: readonly FreeCardEntry[],
  owned: ReadonlySet<string> | null = null,
): MissionDeckCost {
  const list = buildList(deck)
  const scratch = deckCost(list, table, { free })
  const missing = owned ? deckCost(list, table, { free, owned }) : null
  return { scratch, missing, missingRows: missing ? missing.rows.filter(r => r.need > 0) : [] }
}
