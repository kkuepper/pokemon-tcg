// Count-only Palmeta events from /meta-decks. Same path as card_tracked:
// trackPalmetaEvent stores { name, count } and nothing else, no visitor id,
// sent with or without cookie consent, never into the index.html queue stub.
// If a.js is still missing, the count is retried briefly, then dropped.

import { cardTrackedAwaitingScript, trackPalmetaEvent } from '../analytics'

export const META_DECK_CLICK_TRACKER = 'meta_deck_click_tracker'
export const META_DECK_CLICK_CARD = 'meta_deck_click_card'
export const META_DECK_CLICK_LIMITLESS = 'meta_deck_click_limitless'
export const META_SORT_COST = 'meta_sort_cost'

export const META_DECK_EVENT_NAMES = [
  META_DECK_CLICK_TRACKER,
  META_DECK_CLICK_CARD,
  META_DECK_CLICK_LIMITLESS,
  META_SORT_COST,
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
