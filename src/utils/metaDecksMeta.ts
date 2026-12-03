// /meta-decks title and description. The description leads with the free
// cards and names a real computed figure, so it is built from the deck data
// and the free-card list for a given "now": the prerender (scripts/prerender.js
// via entry-server) uses the build time, the browser its own clock.
import freeCardsData from '../data/freeCards.json'
import type { MetaDeckListItem, MetaDeckSummary } from '../types/metaDeck'
import { META_DECKS_META, type PageMeta } from './pageMeta'
import {
  cachedSim,
  deckCost,
  formatUntil,
  liveFreeCards,
  primeDeckCache,
  shopOnly,
  type DeckCost,
  type DeckSimResult,
  type FreeCardEntry,
  type FreeCardsData,
} from './deckCost'

export const FREE_CARDS = freeCardsData as FreeCardsData

export const DESCRIPTION_MIN = 140
export const DESCRIPTION_MAX = 160

/** "A", "A and B", "A, B and C" */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Packs as the page prints them: "about 140". */
export function roundPacks(n: number): number {
  if (!isFinite(n)) return n
  if (n < 50) return Math.round(n)
  if (n < 500) return Math.round(n / 5) * 5
  return Math.round(n / 10) * 10
}

interface Candidate {
  deck: MetaDeckListItem
  cost: DeckCost
  /** Time-limited free copies (missions, gifts): what makes the description news. */
  limited: { name: string; entry: FreeCardEntry }[]
}

/**
 * The description, or null when no ranked deck has time-limited free cards
 * (the caller falls back to the static one in siteMeta.json).
 */
export function metaDecksDescription(
  summary: MetaDeckSummary | null,
  now: Date,
  free: readonly FreeCardEntry[] = FREE_CARDS.freeCards,
): string | null {
  const table = summary?.costTable
  if (!summary || !table) return null
  primeDeckCache(summary.costCache)
  const live = liveFreeCards(free, now)
  const candidates: Candidate[] = []
  for (const deck of summary.decks) {
    if (!deck.meetsSampleGate || !deck.buildList) continue
    const cost = deckCost(deck.buildList, table, { free: live })
    if (!isFinite(cost.packs) || cost.packs <= 0) continue
    const limited = cost.rows
      .filter(r => r.free > 0)
      .map(r => ({ name: r.name, entry: r.freeSources.find(s => s.end != null) }))
      .filter((x): x is { name: string; entry: FreeCardEntry } => !!x.entry)
    if (limited.length) candidates.push({ deck, cost, limited })
  }
  for (const c of candidates) {
    // One source, so the sentence can name it; the soonest-ending one.
    const entry = [...c.limited].sort((a, b) => Date.parse(a.entry.end!) - Date.parse(b.entry.end!))[0].entry
    const names = c.limited.filter(l => l.entry.source === entry.source && l.entry.end === entry.end).map(l => l.name)
    const packs = roundPacks(c.cost.packs).toLocaleString('en-US')
    for (let k = Math.min(names.length, 3); k >= 1; k--) {
      const shown = names.slice(0, k)
      const verb = shown.length > 1 ? 'are' : 'is'
      const lead = `${joinNames(shown)} ${verb} free from ${entry.source.toLowerCase()} until ${formatUntil(entry.end)}, so ${c.deck.name} needs about ${packs} packs for the rest.`
      for (const tail of [
        ' True F2P cost of every Pokémon TCG Pocket meta deck.',
        ' True F2P cost of every Pokémon TCG Pocket meta deck, free cards included.',
        ' See the true F2P cost of every Pokémon TCG Pocket meta deck, free cards included.',
        ' True F2P cost of every Pocket meta deck.',
        ' True F2P cost of every meta deck.',
        ' Pokémon TCG Pocket meta decks.',
        '',
      ]) {
        const text = lead + tail
        if (text.length >= DESCRIPTION_MIN && text.length <= DESCRIPTION_MAX) return text
      }
    }
  }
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
  return { ...META_DECKS_META, description: metaDecksDescription(summary, now) ?? META_DECKS_META.description }
}
