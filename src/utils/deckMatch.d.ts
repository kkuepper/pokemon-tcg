/** A live deck the matcher may pick: a row of deck-pages/index.json or meta-decks-summary.json. */
export interface DeckMatchCandidate {
  slug: string
  games?: number
  strength?: number | null
  /** Pokémon card names in the deck (optional; build time adds them from the deck page). */
  pokemon?: string[]
}

export interface DeckPokemon {
  species: string
  mega: boolean
  ex: boolean
}

export const DECK_MATCH_OVERRIDES: Record<string, string>

export function parseDeckPokemon(value: string): DeckPokemon[]

/** Slug of the best live deck for `slug`, or null (send the visitor to /meta-decks). */
export function bestDeckMatch(
  slug: string,
  decks: ReadonlyArray<DeckMatchCandidate>,
  overrides?: Record<string, string>,
): string | null
