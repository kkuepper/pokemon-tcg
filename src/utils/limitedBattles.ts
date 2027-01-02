// Pure helpers for /limited-battles (src/views/LimitedBattlesView.vue):
// event status, format legality checks, deck rows, QR deck codes, F2P pack
// costs and sorting. Data: src/data/limitedBattles.ts.

import {
  ALLOWED_EXCEPTION_IDS,
  LIMITED_CARDS,
  LIMITED_EVENT,
  type LimitedCard,
  type LimitedCardId,
  type LimitedDeck,
} from '../data/limitedBattles'
import type { Card } from '../types/card'
import type { CostTable, FreeCardEntry } from './deckCost'
import { buildMissionCostTable, deckPayload, missionDeckCost, type MissionDeckCost } from './stepUpMissions'
import { ENERGY_VALUES } from '../vendor/tcgp-deck-qr/payload.js'

export interface LimitedDeckRow {
  card: LimitedCard
  copies: number
}

export type LimitedSort = 'winRate' | 'cheapest'
export type LimitedFilter = 'all' | 'top' | 'budget'

/** Two decks are roughly even when their 95% confidence intervals overlap. */
export function limitedDecksOverlap(
  a: Pick<LimitedDeck, 'winRate' | 'ci95'>,
  b: Pick<LimitedDeck, 'winRate' | 'ci95'>,
): boolean {
  return a.winRate - a.ci95 <= b.winRate + b.ci95 && b.winRate - b.ci95 <= a.winRate + a.ci95
}

export function isLimitedEventEnded(now: Date = new Date()): boolean {
  // The event runs through the whole 05:59 UTC minute and ends at 06:00 UTC.
  return now.getTime() >= Date.parse(LIMITED_EVENT.endsAt) + 60_000
}

export function cardSetOf(cardId: LimitedCardId): string {
  const i = cardId.lastIndexOf('-')
  return i === -1 ? cardId : cardId.slice(0, i)
}

export function isCardLegalInLimited(cardId: LimitedCardId): boolean {
  const set = cardSetOf(cardId)
  if ((LIMITED_EVENT.allowedSets as readonly string[]).includes(set)) return true
  return ALLOWED_EXCEPTION_IDS.has(cardId)
}

export function checkLimitedDeck(deck: LimitedDeck): {
  ok: boolean
  totalCards: number
  illegalCards: string[]
  overCopyNames: string[]
} {
  let totalCards = 0
  const illegalCards: string[] = []
  const byName = new Map<string, number>()

  for (const [id, copies] of deck.cards) {
    totalCards += copies
    if (!isCardLegalInLimited(id)) illegalCards.push(id)
    const card = LIMITED_CARDS[id]
    if (!card) throw new Error(`limitedBattles: unknown card ${id}`)
    byName.set(card.name, (byName.get(card.name) ?? 0) + copies)
  }

  const overCopyNames = [...byName.entries()].filter(([, n]) => n > 2).map(([name]) => name)
  return {
    ok: totalCards === 20 && illegalCards.length === 0 && overCopyNames.length === 0,
    totalCards,
    illegalCards,
    overCopyNames,
  }
}

export function limitedDeckRows(deck: LimitedDeck): {
  pokemon: LimitedDeckRow[]
  trainers: LimitedDeckRow[]
} {
  const pokemon: LimitedDeckRow[] = []
  const trainers: LimitedDeckRow[] = []
  for (const [id, copies] of deck.cards) {
    const card = LIMITED_CARDS[id]
    if (!card) throw new Error(`limitedBattles: unknown card ${id}`)
    ;(card.category === 'pokemon' ? pokemon : trainers).push({ card, copies })
  }
  return { pokemon, trainers }
}

export function limitedDeckPayload(deck: LimitedDeck): string {
  const energyCode = ENERGY_VALUES.get(deck.energy.toLowerCase())
  if (energyCode == null) throw new Error(`limitedBattles: unknown energy ${deck.energy}`)
  return deckPayload({ cards: deck.cards, energy: [energyCode] }, LIMITED_CARDS)
}

export function limitedDeckQrFileName(deck: Pick<LimitedDeck, 'id'>): string {
  return `limited-battles-${deck.id}-deck-code.png`
}

export function isBudgetDeck(deck: LimitedDeck): boolean {
  return deck.tag === 'No-ex budget' && deck.cards.every(([id]) => !LIMITED_CARDS[id]?.isEx)
}

export function deckSetsLabel(deck: LimitedDeck): string[] {
  const sets = new Set<string>()
  for (const [id] of deck.cards) {
    const set = cardSetOf(id)
    if (set === 'C1' || set === 'C2') sets.add(set)
  }
  return [...sets].sort()
}

/** Round pack count to the nearest 5 (matching /step-up-missions and /meta-decks). */
export function roundToFivePacks(packs: number): number {
  if (packs <= 0) return 0
  return Math.max(5, Math.round(packs / 5) * 5)
}

export function formatPacksRounded(packs: number): string {
  const r = roundToFivePacks(packs)
  return r === 0 ? '0 packs' : `about ${r} packs`
}

export function buildLimitedCostTable(cards: readonly Card[]): CostTable {
  return buildMissionCostTable(cards, LIMITED_CARDS)
}

export function limitedDeckCost(
  deck: LimitedDeck,
  table: CostTable,
  free: readonly FreeCardEntry[],
  owned: ReadonlySet<string> | null = null,
): MissionDeckCost {
  return missionDeckCost(deck, table, free, owned)
}

export function filterAndSortLimitedDecks(
  decks: readonly LimitedDeck[],
  filter: LimitedFilter,
  sort: LimitedSort,
  costById: ReadonlyMap<string, MissionDeckCost>,
): LimitedDeck[] {
  const filtered = decks.filter((d) => {
    if (filter === 'top') return d.winRate >= 0.5
    if (filter === 'budget') return isBudgetDeck(d)
    return true
  })

  return [...filtered].sort((a, b) => {
    if (sort === 'cheapest') {
      const ca = costById.get(a.id)
      const cb = costById.get(b.id)
      const pa = ca ? (ca.missing ? ca.missing.packs : ca.scratch.packs) : Number.POSITIVE_INFINITY
      const pb = cb ? (cb.missing ? cb.missing.packs : cb.scratch.packs) : Number.POSITIVE_INFINITY
      if (pa !== pb) return pa - pb
    }
    return b.winRate - a.winRate
  })
}
