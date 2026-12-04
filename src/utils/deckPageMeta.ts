// Title, description and canonical path of a deck page. The prerender
// (scripts/prerender.js through entry-server) writes them into the static
// head; DeckPageView applies the same values after client navigation.
import type { DeckPageData } from '../types/deckPage'
import { SITE_URL, type PageMeta } from './pageMeta'
import { deckPagePath, formatRate, matchWinRate, SNAPSHOT_TIME_ZONE } from './deckPage'

export const DECK_DESCRIPTION_MAX = 160

/** Search results cut titles off past about this many characters. */
export const DECK_TITLE_MAX = 65

/** The longest of these that fits DECK_TITLE_MAX; a very long deck name is cut with an ellipsis. */
export function deckPageTitle(name: string): string {
  const options = [
    `${name} Deck — Pokémon TCG Pocket Best List & Matchups`,
    `${name} Deck — TCG Pocket Best List & Deck Code`,
    `${name} Deck — TCG Pocket Best List`,
    `${name} Deck`,
  ]
  const fit = options.find(t => t.length <= DECK_TITLE_MAX)
  return fit ?? `${name.slice(0, DECK_TITLE_MAX - 6).trimEnd()}… Deck`
}

/** "Dec 2026", in Toronto time (the site's dates all use it, so a snapshot near midnight UTC shows one date everywhere). */
function snapshotMonth(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: SNAPSHOT_TIME_ZONE })
}

export function deckPageDescription(page: DeckPageData): string {
  const month = snapshotMonth(page.fetchedAt)
  const when = month ? ` (${month})` : ''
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
    noindex: true,
  }
}
