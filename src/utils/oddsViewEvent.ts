// card_odds_viewed: counted once each time a card's odds are put on screen.
//
// Palmeta only stores named daily counters (a.js keeps `name` and `count` and
// drops anything else; names must match /^[a-z][a-z0-9_]{0,31}$/), and the
// privacy page promises its counts carry no card names or ids. So, like
// card_tracked and its per-source counts, this sends an anonymous total
// `card_odds_viewed` plus a per-set count `card_odds_viewed_<set>`, through
// trackPalmetaEvent (which applies the repo's consent rules: these counts are
// sent whatever the GA choice, never with a visitor id). The full
// { card_id, set } props go to PostHog, which already records card choices.
//
// A deep link can show odds before a.js has replaced the index.html queue
// stub. trackPalmetaEvent refuses to write into the stub, so pending counts
// wait here and are retried for a short while, then dropped.

export interface CardRef {
  id: string
  set: string
}

/** Palmeta counter name for a set, or null when it can't form a valid name. */
export function setEventName(set: string): string | null {
  const name = `card_odds_viewed_${set.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
  return /^[a-z][a-z0-9_]{0,31}$/.test(name) ? name : null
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
        deps.capture('card_odds_viewed', { card_id: card.id, set: card.set })
      } catch {
        // Analytics must never break the odds panel.
      }
      add('card_odds_viewed')
      const perSet = setEventName(card.set)
      if (perSet) add(perSet)
      flush()
    },
    /** Counts still waiting for a.js (for tests). */
    pending(): ReadonlyMap<string, number> {
      return pending
    },
  }
}
