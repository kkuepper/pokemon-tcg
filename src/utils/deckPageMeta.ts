// Title, description and canonical path of a deck page. The prerender
// (scripts/prerender.js through entry-server) writes them into the static
// head; DeckPageView applies the same values after client navigation.
import type { DeckPageData } from '../types/deckPage'
import { SITE_URL, type PageMeta } from './pageMeta'
import { deckPagePath, formatRate, matchWinRate } from './deckPage'

export const DECK_DESCRIPTION_MAX = 160

export function deckPageTitle(name: string): string {
  return `${name} Deck in Pokémon TCG Pocket: Best List, Matchups + Deck Code`
}

export function deckPageDescription(page: DeckPageData): string {
  const month = new Date(page.fetchedAt)
  const when = Number.isNaN(month.getTime())
    ? ''
    : ` (${month.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })})`
  const rate = formatRate(matchWinRate(page))
  const long = `${page.name}: ${rate} win rate in ${page.games.toLocaleString('en-US')} tournament games${when}. Best 20-card list, a scannable deck code, matchups and variants.`
  if (long.length <= DECK_DESCRIPTION_MAX) return long
  const short = `${page.name}: ${rate} win rate${when}. Best list, scannable deck code, matchups and variants.`
  return short.length <= DECK_DESCRIPTION_MAX ? short : `${short.slice(0, DECK_DESCRIPTION_MAX - 1)}…`
}

export function deckPageMeta(page: DeckPageData): PageMeta {
  const img = page.highlightCards.find(c => c.img)?.img
  return {
    path: deckPagePath(page.slug),
    title: deckPageTitle(page.name),
    description: deckPageDescription(page),
    ...(img ? { image: `${SITE_URL}/images/cards/${img}.webp` } : {}),
  }
}

/** Unknown slug (client only; GitHub Pages answers 404 for it). */
export function deckNotFoundMeta(slug: string): PageMeta {
  return {
    path: deckPagePath(slug),
    title: 'Deck not found — Pokémon TCG Pocket Meta Decks',
    description: 'We have no page for this deck. See the current Pokémon TCG Pocket meta decks.',
  }
}
