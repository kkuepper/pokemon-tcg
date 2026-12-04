// Pure helpers for the deck pages (src/views/DeckPageView.vue).
import type { DeckPageCard, DeckPageData, DeckListRow } from '../types/deckPage'
import { deckCost, type CostTable, type BuildListEntry, type DeckCost, type DeckCostRow, type FreeCardEntry } from './deckCost'

/** The tracker section shows only for collections bigger than this (smaller ones are mostly untracked, not missing). */
export const TRACKER_MIN_CARDS = 100

export function showsTrackerSection(trackedCount: number): boolean {
  return trackedCount > TRACKER_MIN_CARDS
}

export interface TrackerStatus {
  canBuild: boolean
  /** Copies still missing (after tracked and free cards). */
  missing: DeckCostRow[]
  /** Missing cards the tracker can't record (promo-only, not on this site): left out of canBuild. */
  unchecked: DeckCostRow[]
  /** Missing-only cost: packs to open. */
  cost: DeckCost
}

export function trackerStatus(
  list: readonly BuildListEntry[],
  table: CostTable,
  owned: ReadonlySet<string>,
  free: readonly FreeCardEntry[] = [],
): TrackerStatus {
  const cost = deckCost(list, table, { owned, free })
  const short = cost.rows.filter(r => r.need > 0)
  const trackable = (r: DeckCostRow) => (table.cards[r.key]?.ids.length ?? 0) > 0
  const missing = short.filter(trackable)
  const unchecked = short.filter(r => !trackable(r))
  return { canBuild: missing.length === 0, missing, unchecked, cost }
}

/** Card label; adds the card number when another card in the page has the same name (two different Charmander). */
export function cardLabel(key: string, cards: Record<string, DeckPageCard>): string {
  const card = cards[key]
  if (!card) return key
  const clash = Object.entries(cards).some(([k, c]) => k !== key && c.name === card.name)
  return clash && card.id ? `${card.name} (${card.id})` : card.name
}

export interface DiffPart {
  text: string
  removed: boolean
}

/** "+1 Sabrina", "+1 Rocky Helmet", then "−2 Poké Ball" (removed: struck through on the page). */
export function formatDiff(
  diff: { added: DeckListRow[]; removed: DeckListRow[] } | undefined,
  cards: Record<string, DeckPageCard>,
): DiffPart[] {
  if (!diff) return []
  return [
    ...diff.added.map(([k, n]) => ({ text: `+${n} ${cardLabel(k, cards)}`, removed: false })),
    ...diff.removed.map(([k, n]) => ({ text: `−${n} ${cardLabel(k, cards)}`, removed: true })),
  ]
}

/** "54.2%", always one decimal ("50.0%") so a column of rates lines up; "—" without games. */
export function formatRate(rate: number | null | undefined): string {
  if (rate == null || Number.isNaN(rate)) return '—'
  return `${(rate * 100).toFixed(1)}%`
}

/**
 * wins / games, where games = wins + losses + ties (a tie is a game not won).
 * The one win-rate definition on the site: /meta-decks (scripts/metaDeckStats.js)
 * and the deck pages (scripts/deckVariants.js) use it too.
 */
export function matchWinRate(r: { wins: number; losses: number; ties?: number }): number | null {
  const n = r.wins + r.losses + (r.ties ?? 0)
  return n > 0 ? r.wins / n : null
}

export const ENERGY_LABELS: Record<number, string> = {
  1: 'Grass', 2: 'Fire', 3: 'Water', 4: 'Lightning', 5: 'Psychic', 6: 'Fighting', 7: 'Darkness', 8: 'Metal',
}

export function energyLabel(values: readonly number[] | null | undefined): string {
  return (values ?? []).map(v => ENERGY_LABELS[v] ?? `#${v}`).join(' + ')
}

/** File name for the saved QR image. */
export function qrFileName(slug: string, variant: number): string {
  return `${slug}${variant > 0 ? `-variant-${variant + 1}` : ''}-deck-code.png`
}

/**
 * Time zone of every date the deck pages print. Fixed (not the visitor's), so
 * the prerender and the browser print the same day.
 */
export const SNAPSHOT_TIME_ZONE = 'America/Toronto'

/** Snapshot date as the page prints it: "Dec 3, 2026" in Toronto time. */
export function formatSnapshotDate(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: SNAPSHOT_TIME_ZONE })
}

/** "Nov 26 – Dec 3, 2026" (year once when both ends share it), Toronto time. */
export function formatSnapshotRange(startIso: string | undefined, endIso: string | undefined): string {
  const end = formatSnapshotDate(endIso)
  const start = formatSnapshotDate(startIso)
  if (!start || !end) return start || end
  const year = (s: string) => s.slice(-4)
  return year(start) === year(end) ? `${start.slice(0, -6)} – ${end}` : `${start} – ${end}`
}

/** Matchup rows split into the ones shown by default (enough games) and the rest, behind "Show more". */
export function splitMatchups<T extends { enoughData: boolean }>(rows: readonly T[]): { shown: T[]; more: T[] } {
  return { shown: rows.filter(r => r.enoughData), more: rows.filter(r => !r.enoughData) }
}

export function deckPagePath(slug: string): string {
  return `/meta-decks/${slug}`
}

export type { DeckPageData }
