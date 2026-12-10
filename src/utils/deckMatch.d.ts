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

/** Multi-token species slug ('ho-oh') → written name ('Ho-Oh'). */
export const MULTI_TOKEN_SPECIES: Readonly<Record<string, string>>

/** 'mega-charizard-y-ex' → 'Mega Charizard Y ex', 'ho-oh-ex-charizard' → 'Ho-Oh ex Charizard'. */
export function displayNameForSlug(slug: string): string

export function parseDeckPokemon(value: string): DeckPokemon[]

/** Slug of the best live deck for `slug`, or null (send the visitor to /meta-decks). */
export function bestDeckMatch(
  slug: string,
  decks: ReadonlyArray<DeckMatchCandidate>,
  overrides?: Record<string, string>,
): string | null

/** `url` plus the visitor's ?query and #hash, merged into any query `url` already has. */
export function withSearch(url: string, search?: string, hash?: string): string

/** Matched deck page, or `${base}meta-decks?retired=<slug>` when `target` is null. */
export function deckRedirectTarget(base: string, slug: string, target: string | null): string

/** The ?retired= value /meta-decks may show (a valid deck slug), or null. */
export function retiredParam(value: unknown): string | null
