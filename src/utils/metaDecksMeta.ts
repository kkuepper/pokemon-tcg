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
  shopOnly,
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

export type MetaSort = 'meta' | 'cost'

/** Current meta: play share, then win rate, then name. */
export function compareByMeta(
  a: { playShare: number | null; winRate: number | null; name: string },
  b: { playShare: number | null; winRate: number | null; name: string },
): number {
  const share = (b.playShare ?? 0) - (a.playShare ?? 0)
  if (share !== 0) return share
  const win = (b.winRate ?? 0) - (a.winRate ?? 0)
  if (win !== 0) return win
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

/**
 * "Current meta" (default): play share, then win rate.
 * "Cheapest to build": true F2P P50 packs, then the same meta tie-break.
 */
export function sortMetaDecks<T extends { playShare: number | null; winRate: number | null; name: string }>(
  decks: readonly T[],
  mode: MetaSort,
  packsOf?: (deck: T) => number | undefined,
): T[] {
  return [...decks].sort((a, b) => {
    if (mode === 'cost' && packsOf) {
      const pa = packsOf(a)
      const pb = packsOf(b)
      const fa = pa != null && isFinite(pa) ? pa : Number.POSITIVE_INFINITY
      const fb = pb != null && isFinite(pb) ? pb : Number.POSITIVE_INFINITY
      if (fa !== fb) return fa - fb
    }
    return compareByMeta(a, b)
  })
}

/**
 * Optional computed description. The page uses Marketing's static copy in
 * siteMeta.json (current meta first, F2P cost second, ≤ 160 characters), so
 * this returns null unless a future computed line also fits.
 */
export function metaDecksDescription(
  _summary: MetaDeckSummary | null,
  _now: Date,
  _free: readonly FreeCardEntry[] = FREE_CARDS.freeCards,
): string | null {
  return null
}

/**
 * The simulated cost of every deck at `now`, with and without the live free
 * cards (shop cards always free), keyed by simulation key. The build stores it
 * in meta-decks-summary.json (costCache), so the page never runs the Monte
 * Carlo for its first render; a later "now" or a collection only simulates
 * what changed, with the same seeds.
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
    for (const f of [live, shopOnly(live)]) {
      const cost = deckCost(deck.buildList, table, { free: f })
      out[cost.simKey] = cachedSim(cost.simKey)!
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
}

export function metaDecksMeta(summary: MetaDeckSummary | null, now: Date): PageMeta {
  return {
    ...META_DECKS_META,
    title: metaDecksTitle(summary?.fetchedAt),
    description: metaDecksDescription(summary, now) ?? META_DECKS_META.description,
  }
}
