// Count-only Palmeta events from /meta-decks and the deck pages (/meta-decks/<slug>). Same path as card_tracked:
// trackPalmetaEvent stores { name, count } and nothing else, no visitor id,
// sent with or without cookie consent, never into the index.html queue stub.
// If a.js is still missing, the count is retried briefly, then dropped.

import { cardTrackedAwaitingScript, trackPalmetaEvent } from '../analytics'

export const META_DECK_CLICK_TRACKER = 'meta_deck_click_tracker'
export const META_DECK_CLICK_CARD = 'meta_deck_click_card'
export const META_DECK_CLICK_LIMITLESS = 'meta_deck_click_limitless'
export const META_SORT_COST = 'meta_sort_cost'
export const META_SORT_PLAYED = 'meta_sort_played'
/** /meta-decks: a deck row was clicked through to its deck page. */
export const META_DECK_OPEN = 'meta_deck_open'
/** Deck page: a deck-code QR was on screen (once per page view). */
export const META_DECK_QR_VIEW = 'meta_deck_qr_view'
export const META_DECK_QR_SAVE = 'meta_deck_qr_save'
export const META_DECK_VARIANT_OPEN = 'meta_deck_variant_open'
export const META_DECK_MATCHUP_CLICK = 'meta_deck_matchup_click'
/** Deck page tracker section shown with "You can build this now". */
export const DECK_PAGE_TRACKER_BUILD = 'deck_page_tracker_build'
/** Deck page tracker section shown with missing cards. */
export const DECK_PAGE_TRACKER_MISSING = 'deck_page_tracker_missing'

export const META_DECK_EVENT_NAMES = [
  META_DECK_CLICK_TRACKER,
  META_DECK_CLICK_CARD,
  META_DECK_CLICK_LIMITLESS,
  META_SORT_COST,
  META_SORT_PLAYED,
  META_DECK_OPEN,
  META_DECK_QR_VIEW,
  META_DECK_QR_SAVE,
  META_DECK_VARIANT_OPEN,
  META_DECK_MATCHUP_CLICK,
  DECK_PAGE_TRACKER_BUILD,
  DECK_PAGE_TRACKER_MISSING,
] as const

export type MetaDeckEventName = (typeof META_DECK_EVENT_NAMES)[number]

/** Palmeta event-name rule (analytics limits.ts): lowercase, digits, underscore, ≤ 32 chars. */
export const PALMETA_EVENT_NAME = /^[a-z][a-z0-9_]{0,31}$/u

const RETRY_MS = 1000
const MAX_RETRIES = 15
const pending = new Map<MetaDeckEventName, number>()
let retries = 0
let timerSet = false

function flush() {
  for (const [name, count] of [...pending]) {
    let sent = false
    try {
      sent = trackPalmetaEvent(name, count)
    } catch {
      sent = false
    }
    if (sent) pending.delete(name)
  }
  if (pending.size === 0) {
    retries = 0
    return
  }
  if (!cardTrackedAwaitingScript() || retries >= MAX_RETRIES) {
    pending.clear()
    retries = 0
    return
  }
  if (!timerSet && typeof window !== 'undefined') {
    timerSet = true
    retries++
    window.setTimeout(() => {
      timerSet = false
      flush()
    }, RETRY_MS)
  }
}

/** One anonymous count. Safe to call from a click handler; never throws. */
export function trackMetaDeckCount(name: MetaDeckEventName): void {
  try {
    pending.set(name, (pending.get(name) ?? 0) + 1)
    flush()
  } catch {
    // Analytics must never break the page.
  }
}
