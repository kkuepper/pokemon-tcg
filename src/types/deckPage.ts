import type { BuildListEntry, CostTable } from '../utils/deckCost'

/** A card on a deck page (scripts/deckPages.js cardEntry). */
export interface DeckPageCard {
  name: string
  category: 'pokemon' | 'trainer'
  /** This site's printing (lowest rarity of the card); absent for promo-only cards. */
  id?: string
  /** Card page, e.g. /charizard-ex-a1-036. */
  path?: string
  /** Image under images/cards/: "A1/36". */
  img?: string
  /** Not in the card database: can't go into a deck code. */
  unknown?: boolean
}

/** [card key, copies] */
export type DeckListRow = [string, number]

export interface DeckVariant {
  lists: number
  wins: number
  losses: number
  ties: number
  games: number
  winRate: number | null
  wilson: number
  enoughData: boolean
  list: DeckListRow[]
  /** vs the recommended (first) variant */
  diff?: { added: DeckListRow[]; removed: DeckListRow[] }
  /** Base64 deck code for the in-game scanner; null when a card or the Energy can't be encoded. */
  qr: string | null
  energy: number[] | null
  qrIssue?: 'cards' | 'energy'
  qrMissing?: string[]
}

export interface DeckMatchupRow {
  opponentId: string
  opponentName: string
  opponentSlug: string
  wins: number
  losses: number
  ties: number
  games: number
  winRate: number | null
  enoughData: boolean
}

export interface DeckKeyCard {
  name: string
  img?: string
  path?: string
}

/** public/deck-pages/<slug>.json */
export interface DeckPageData {
  fetchedAt: string
  sampleWindowStart?: string
  sampleWindowDays?: number
  tournamentCount?: number
  source?: string
  slug: string
  id: string
  name: string
  wins: number
  losses: number
  ties: number
  games: number
  deckEntries: number
  playShare: number | null
  /** Luck-adjusted strength (see MetaDeck.strength); absent in older snapshots. */
  strength?: number
  strengthLow?: number
  strengthHigh?: number
  strengthRank?: number
  /** How many decks are ranked by strength. */
  strengthRanked?: number
  highlightCards: DeckKeyCard[]
  clusteredLists: number
  variantCount: number
  variantMinGames: number
  variantMaxDistance: number
  matchupMinGames: number
  cards: Record<string, DeckPageCard>
  variants: DeckVariant[]
  hiddenVariants: { count: number; lists: number }
  matchups: { rows: DeckMatchupRow[]; bestId: string | null; worstId: string | null }
  costTable: CostTable
  buildList: BuildListEntry[]
}
