import type { BuildListEntry, CostTable, DeckSimResult } from '../utils/deckCost'

export interface MetaCardRef {
  name: string
  cardId?: string
  imageSet?: string
  imageNum?: number
  /** Key cards only: share of lists running the card, and copies when they do. */
  listRate?: number
  avgCount?: number
}

export interface MetaDeckOtherCard extends MetaCardRef {
  category: string
  listRate: number
  avgCount: number
}

export interface MetaMatchupRow {
  opponentId: string
  opponentName: string
  wins: number
  losses: number
  ties: number
  games: number
  winRate: number
}

export interface MetaDeckMatchups {
  hasData: boolean
  favorable: MetaMatchupRow[]
  unfavorable: MetaMatchupRow[]
}

export interface MetaDeck {
  id: string
  name: string
  icons: string[]
  highlightCards: MetaCardRef[]
  otherCards: MetaDeckOtherCard[]
  playShare: number | null
  winRate: number | null
  wins: number
  losses: number
  ties: number
  games: number
  deckEntries: number
  consistencyScore: number | null
  brickRiskScore: number | null
  consistencySample: number
  matchups: MetaDeckMatchups
  meetsSampleGate: boolean
  /**
   * Expected win rate against the window's field for an average pilot, with
   * pilot skill, pairings and luck modelled out (scripts/deckStrength.js).
   * Absent in snapshots from before it existed.
   */
  strength?: number | null
  /** Likely range of `strength` (payload.strengthInterval of bootstrap refits). */
  strengthLow?: number | null
  strengthHigh?: number | null
  /** 1 = strongest, among decks passing the sample gate. */
  strengthRank?: number
  /** Deck page slug when the archetype has a page (scripts/deckPages.js). */
  slug?: string
}

export interface MetaDecksPayload {
  game: string
  fetchedAt: string
  tournamentCount: number
  sampleWindowDays?: number
  sampleWindowStart?: string
  rankMinGames?: number
  rankMinEntries?: number
  totalDeckEntries: number
  totalMatches?: number
  /** Share of bootstrap refits inside strengthLow…strengthHigh (0.8). */
  strengthInterval?: number
  /** Bootstrap refits behind strengthLow…strengthHigh. */
  strengthRuns?: number
  /** Decks with a strengthRank. */
  strengthRanked?: number
  /** What strength was fitted on: this window plus older cached weeks (scripts/matchHistory.js). */
  strengthHistory?: { days: number; halfLifeDays: number | null; tournaments: number; matches: number; missing: number }
  refreshFailedAt?: string
  source?: string
  docs?: string
  error?: string
  decks: MetaDeck[]
}

/** A deck's key card in public/meta-decks-summary.json; `path` when the card has an odds page. */
export interface MetaDeckKeyCard extends Omit<MetaCardRef, 'cardId'> {
  path?: string
}

/** One deck as the collapsed list shows it (scripts/metaDeckSummary.js). */
export type MetaDeckListItem = Pick<
  MetaDeck,
  | 'id' | 'name' | 'playShare' | 'winRate' | 'games' | 'deckEntries' | 'consistencyScore' | 'brickRiskScore' | 'consistencySample' | 'meetsSampleGate'
  | 'strength' | 'strengthLow' | 'strengthHigh' | 'strengthRank'
> & {
  highlightCards: MetaDeckKeyCard[]
  /** Deck page slug (/meta-decks/<slug>); only decks with a page have one. */
  slug?: string
  /** Core list for the cost: [key into costTable.cards, copies]. */
  buildList?: BuildListEntry[]
}

/** public/meta-decks-summary.json: payload header fields plus the deck list. */
export type MetaDeckSummary = Omit<MetaDecksPayload, 'decks' | 'docs'> & {
  decks: MetaDeckListItem[]
  /** Cards and boosters the decks' build lists use (scripts/metaDeckSummary.js). */
  costTable?: CostTable
  /** When costCache was computed (decides which free cards were live). */
  costsAt?: string
  /** Simulated deck costs by simulation key (utils/metaDecksMeta.ts precomputeCosts). */
  costCache?: Record<string, DeckSimResult>
}
