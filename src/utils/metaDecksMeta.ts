// /meta-decks title and description. The title fills in the snapshot month
// and year (from the Limitless fetch date). The description leads with the
// current meta, then F2P cost, and stays ≤ 160 characters.
import freeCardsData from '../data/freeCards.json'
import type { MetaDeckSummary } from '../types/metaDeck'
import { META_DECKS_META, type PageMeta } from './pageMeta'
import {
  cachedSim,
  deckCost,
  liveFreeCards,
  type DeckCost,
  type DeckSimResult,
  type FreeCardEntry,
  type FreeCardsData,
} from './deckCost'

export const FREE_CARDS = freeCardsData as FreeCardsData

export const DESCRIPTION_MIN = 140
export const DESCRIPTION_MAX = 160

/**
 * Search-result title. Marketing's wording with a full month name runs past
 * 65 characters ("December 2026" makes 68), so the month is the short form
 * ("Dec 2026") and the rest is kept: 63 characters.
 * `fetchedAt` is the Limitless snapshot date (UTC).
 */
export function metaDecksTitle(fetchedAt: string | undefined): string {
  const date = fetchedAt ? new Date(fetchedAt) : null
  const valid = date && !Number.isNaN(date.getTime())
  const month = valid
    ? date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : null
  return month
    ? `Pokémon TCG Pocket Meta Decks (${month}): Best Decks & F2P Cost`
    : 'Pokémon TCG Pocket Meta Decks: Best Decks & F2P Cost'
}

/** Packs as the page prints them: "about 140". */
export function roundPacks(n: number): number {
  if (!isFinite(n)) return n
  if (n < 50) return Math.round(n)
  if (n < 500) return Math.round(n / 5) * 5
  return Math.round(n / 10) * 10
}

/** The deck list says what a visitor is missing only above this many tracked cards (smaller collections are mostly untracked, not missing). */
export const LIST_TRACKER_MIN_CARDS = 60

export interface YourPacks {
  /** No packs needed, and nothing left to claim from missions. */
  hasAll: boolean
  text: string
}

/**
 * The deck list's line for a tracked collection, from the deck's cost after
 * free and tracked cards. Hedged, because the tracker knows whether you have a
 * card, not how many. An untracked card that only a mission or gift covers is
 * free, not something you have; shop cards are assumed (the tracker can't
 * record them). Null when the deck needs a card we can't price or track.
 */
export function yourPacks(cost: Pick<DeckCost, 'packs' | 'notInPacks' | 'rows'>): YourPacks | null {
  if (cost.notInPacks.length > 0 || !isFinite(cost.packs)) return null
  if (cost.packs <= 0) {
    const toClaim = cost.rows.some(r => !r.tracked && r.free > 0 && r.freeSources.every(s => s.sourceType !== 'shop'))
    return toClaim
      ? { hasAll: false, text: 'No packs needed: the missing cards are free from missions' }
      : { hasAll: true, text: 'You probably have all the cards' }
  }
  const n = Math.max(1, roundPacks(cost.packs))
  return { hasAll: false, text: `You might need to open ${n.toLocaleString('en-US')} pack${n === 1 ? '' : 's'} to get all the cards` }
}

export type MetaSort = 'strength' | 'played' | 'cost'

type Sortable = {
  playShare: number | null
  winRate: number | null
  name: string
  strength?: number | null
}

const byName = (a: Sortable, b: Sortable) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

/** Most played: play share, then win rate, then name. */
export function compareByPlayShare(a: Sortable, b: Sortable): number {
  const share = (b.playShare ?? 0) - (a.playShare ?? 0)
  if (share !== 0) return share
  const win = (b.winRate ?? 0) - (a.winRate ?? 0)
  if (win !== 0) return win
  return byName(a, b)
}

/**
 * Strongest: luck-adjusted strength, then play share. A snapshot from before
 * strength existed has none: raw win rate stands in.
 */
export function compareByStrength(a: Sortable, b: Sortable): number {
  const sa = a.strength ?? a.winRate ?? 0
  const sb = b.strength ?? b.winRate ?? 0
  if (sa !== sb) return sb - sa
  return compareByPlayShare(a, b)
}

/**
 * "Strongest" (default): strength, then play share.
 * "Most played": play share, then win rate.
 * "Cheapest to build": P50 packs (from scratch, or what a tracked collection is missing), then strength.
 */
export function sortMetaDecks<T extends Sortable>(
  decks: readonly T[],
  mode: MetaSort,
  packsOf?: (deck: T) => number | undefined,
): T[] {
  return [...decks].sort((a, b) => {
    if (mode === 'played') return compareByPlayShare(a, b)
    if (mode === 'cost' && packsOf) {
      const pa = packsOf(a)
      const pb = packsOf(b)
      const fa = pa != null && isFinite(pa) ? pa : Number.POSITIVE_INFINITY
      const fb = pb != null && isFinite(pb) ? pb : Number.POSITIVE_INFINITY
      if (fa !== fb) return fa - fb
    }
    return compareByStrength(a, b)
  })
}

/**
 * The simulated cost of every deck at `now`, after the live free cards,
 * keyed by simulation key. The build stores it in meta-decks-summary.json
 * (costCache), so the page never runs the Monte Carlo for its first render; a
 * later "now" or a collection only simulates what changed, with the same seeds.
 */
export function precomputeCosts(
  summary: Pick<MetaDeckSummary, 'decks' | 'costTable'>,
  now: Date,
  free: readonly FreeCardEntry[] = FREE_CARDS.freeCards,
): Record<string, DeckSimResult> {
  const table = summary.costTable
  const out: Record<string, DeckSimResult> = {}
  if (!table) return out
  const live = liveFreeCards(free, now)
  for (const deck of summary.decks) {
    if (!deck.buildList?.length) continue
    const cost = deckCost(deck.buildList, table, { free: live })
    out[cost.simKey] = cachedSim(cost.simKey)!
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
}

export function metaDecksMeta(summary: MetaDeckSummary | null, _now: Date): PageMeta {
  return {
    ...META_DECKS_META,
    title: metaDecksTitle(summary?.fetchedAt),
    description: META_DECKS_META.description,
  }
}
