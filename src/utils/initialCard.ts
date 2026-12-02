// The card a prerendered card page was built for.
//
// scripts/prerender.js renders each card page with this card already
// selected and inlines the same card as JSON (window.__PRERENDERED_CARD__).
// main.ts provides it to the app, so App.vue's first render shows that card
// immediately instead of the home view while cards.json is still loading.
// That keeps the first client render identical to the static HTML (no flash).
import type { InjectionKey } from 'vue'
import type { Card } from '../types/card'
import { slugToId } from './slug'

export const INITIAL_CARD_KEY: InjectionKey<Card | null> = Symbol('initialCard')

declare global {
  interface Window {
    __PRERENDERED_CARD__?: Card
  }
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
 * Inline <script> that hands the card to the client. JSON is escaped so a
 * card name can't close the script tag.
 */
export function prerenderedCardScript(card: Card): string {
  const json = JSON.stringify(card).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  return `<script>window.__PRERENDERED_CARD__=${json}</script>`
}
