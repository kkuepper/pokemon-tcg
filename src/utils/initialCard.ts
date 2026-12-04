// The card a prerendered card page was built for.
//
// scripts/prerender.js renders each card page with this card already
// selected and inlines the same card as JSON (window.__PRERENDERED_CARD__).
// main.ts provides it to the app, so App.vue's first render shows that card
// immediately instead of the home view while cards.json is still loading.
// That keeps the first client render identical to the static HTML (no flash).
import type { InjectionKey } from 'vue'
import type { Card } from '../types/card'
import type { MetaDeckSummary } from '../types/metaDeck'
import type { DeckPageData } from '../types/deckPage'
import { slugToId } from './slug'

export const INITIAL_CARD_KEY: InjectionKey<Card | null> = Symbol('initialCard')
/**
 * /meta-decks during the build-time prerender: the deck list to render. The
 * browser doesn't get it inlined; main.ts fetches it before mounting.
 */
export const INITIAL_META_DECKS_KEY: InjectionKey<MetaDeckSummary | null> = Symbol('initialMetaDecks')
/**
 * /meta-decks during the build-time prerender: the build's __BUILD_TIME__ (ms),
 * read from the built index.html, so the static page decides which free cards
 * are live at the same instant the client bundle's first render does.
 */
export const INITIAL_NOW_KEY: InjectionKey<number | null> = Symbol('initialNow')

/**
 * A deck page (/meta-decks/<slug>): its data, inlined into the prerendered
 * HTML as window.__PRERENDERED_DECK__ so the first client render matches it.
 */
export const INITIAL_DECK_PAGE_KEY: InjectionKey<DeckPageData | null> = Symbol('initialDeckPage')

declare global {
  interface Window {
    __PRERENDERED_CARD__?: Card
    __PRERENDERED_DECK__?: DeckPageData
  }
}

export function readPrerenderedDeck(): DeckPageData | null {
  if (typeof window === 'undefined') return null
  const deck = window.__PRERENDERED_DECK__
  return deck && typeof deck.slug === 'string' ? deck : null
}

export function prerenderedDeckScript(page: DeckPageData): string {
  return inlineJsonScript('__PRERENDERED_DECK__', page)
}

export function readPrerenderedCard(): Card | null {
  if (typeof window === 'undefined') return null
  const card = window.__PRERENDERED_CARD__
  return card && typeof card.id === 'string' ? card : null
}

/** The initial card, only if it is the one the URL slug names. */
export function initialCardForSlug(slug: string | string[] | undefined, card: Card | null): Card | null {
  if (!card || typeof slug !== 'string' || !slug) return null
  return slugToId(slug) === card.id.toLowerCase() ? card : null
}

/**
 * Inline <script> that hands prerendered data to the client. JSON is escaped
 * so a string in it can't close the script tag.
 */
export function inlineJsonScript(globalName: string, value: unknown): string {
  const json = JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  return `<script>window.${globalName}=${json}</script>`
}

export function prerenderedCardScript(card: Card): string {
  return inlineJsonScript('__PRERENDERED_CARD__', card)
}
