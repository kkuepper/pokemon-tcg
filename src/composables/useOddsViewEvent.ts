import { onMounted, onUnmounted, watch } from 'vue'
import posthog from 'posthog-js'
import { cardTrackedAwaitingScript, trackPalmetaEvent } from '../analytics'
import { createDisplayDedupe, createOddsViewReporter, type CardRef } from '../utils/oddsViewEvent'

// One queue for the page, so a count still waiting for a.js survives the odds
// panel unmounting.
const reporter = createOddsViewReporter({
  sendCount: trackPalmetaEvent,
  awaitingScript: cardTrackedAwaitingScript,
  capture: (event, props) => posthog.capture(event, props),
  setTimer: (fn, ms) => setTimeout(fn, ms),
})

/**
 * Report card_odds_viewed while a component displays `card()`'s odds.
 * Runs only in the browser: onMounted and a non-immediate watch never fire
 * during the build-time prerender.
 */
export function useOddsViewEvent(card: () => CardRef | null) {
  const dedupe = createDisplayDedupe()
  const report = (c: CardRef | null) => {
    if (!c) {
      dedupe.reset()
      return
    }
    if (dedupe.shouldReport(c.id)) reporter.report(c)
  }
  onMounted(() => report(card()))
  watch(() => card()?.id, () => report(card()))
  onUnmounted(() => dedupe.reset())
}
