// card_odds_viewed: counted once each time a card's odds are put on screen.
//
// Two sends per display:
//   Palmeta  trackPalmetaEvent('card_odds_viewed', n): an anonymous count, the
//            same count-only path as card_tracked (a.js stores { name, count }
//            and nothing else; no card names or ids, no visitor id, sent
//            whatever the GA choice, never through the index.html queue stub).
//   PostHog  posthog.capture('card_odds_viewed', { card_id, set }), like the
//            other PostHog events that already carry card_id.
//
// A deep link can show odds before a.js has replaced the queue stub.
// trackPalmetaEvent refuses to write into the stub, so the count waits here
// (views in the meantime add up into one count) and is retried for a short
// while, then dropped, the same rule as card_tracked.

export const ODDS_VIEW_EVENT = 'card_odds_viewed'

export interface CardRef {
  id: string
  set: string
}

/**
 * Once per card per display. A component that shows odds owns one of these:
 * re-renders, the cards.json load replacing the card object, and route sync
 * re-selecting the same id all pass the same id and are ignored. reset() when
 * the odds leave the screen, so showing the card again counts again.
 */
export function createDisplayDedupe() {
  let shownId: string | null = null
  return {
    /** True the first time this id is shown since the last different id or reset(). */
    shouldReport(id: string): boolean {
      if (id === shownId) return false
      shownId = id
      return true
    },
    reset() {
      shownId = null
    },
  }
}

export interface OddsViewDeps {
  /** trackPalmetaEvent: true once a.js accepted the count. */
  sendCount: (name: string, count: number) => boolean
  /** cardTrackedAwaitingScript: a.js missing or still the queue stub. */
  awaitingScript: () => boolean
  /** posthog.capture */
  capture: (event: string, props: Record<string, unknown>) => void
  setTimer: (fn: () => void, ms: number) => unknown
  retryMs?: number
  maxRetries?: number
}

export function createOddsViewReporter(deps: OddsViewDeps) {
  const retryMs = deps.retryMs ?? 1000
  const maxRetries = deps.maxRetries ?? 15
  const pending = new Map<string, number>()
  let retries = 0
  let timerSet = false

  function flush() {
    for (const [name, count] of [...pending]) {
      let sent = false
      try {
        sent = deps.sendCount(name, count)
      } catch {
        sent = false
      }
      if (sent) pending.delete(name)
    }
    if (pending.size === 0) {
      retries = 0
      return
    }
    // Blocked or missing script: nothing to wait for (same rule as card_tracked).
    if (!deps.awaitingScript() || retries >= maxRetries) {
      pending.clear()
      retries = 0
      return
    }
    if (!timerSet) {
      timerSet = true
      retries++
      deps.setTimer(() => {
        timerSet = false
        flush()
      }, retryMs)
    }
  }

  function add(name: string) {
    pending.set(name, (pending.get(name) ?? 0) + 1)
  }

  return {
    report(card: CardRef) {
      try {
        deps.capture(ODDS_VIEW_EVENT, { card_id: card.id, set: card.set })
      } catch {
        // Analytics must never break the odds panel.
      }
      add(ODDS_VIEW_EVENT)
      flush()
    },
    /** Counts still waiting for a.js (for tests). */
    pending(): ReadonlyMap<string, number> {
      return pending
    },
  }
}
