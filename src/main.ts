import { createApp } from 'vue'
import './style.css'
import Root from './Root.vue'
import { router } from './router'
import posthog from 'posthog-js'
import { hasAnalyticsConsent, installGaPageViews, loadAnalytics } from './analytics'
import { INITIAL_CARD_KEY, INITIAL_DECK_PAGE_KEY, readPrerenderedCard, readPrerenderedDeck } from './utils/initialCard'
import { loadMetaDeckSummary } from './composables/useMetaDecks'
import { settleWithin } from './utils/settleWithin'

installGaPageViews(router)
if (hasAnalyticsConsent()) loadAnalytics()

try {
  posthog.init('phc_zYbiSnzsMpq4qYZmCtnVFtgi4PhUeu2JhaFB4UCJRvpL', {
    api_host: 'https://us.i.posthog.com',
    defaults: '2026-01-30',
    // autocapture and heatmaps each install a global click listener that reads element geometry
    // (getBoundingClientRect), forcing a ~300ms full-page reflow on the large tracker grid. We rely
    // only on explicit posthog.capture(...) calls, so both are safe to disable.
    autocapture: false,
    capture_heatmaps: false,
  })
} catch {
  // PostHog unavailable — analytics disabled, app still works
}

const app = createApp(Root)
app.use(router)
app.provide(INITIAL_CARD_KEY, readPrerenderedCard())
app.provide(INITIAL_DECK_PAGE_KEY, readPrerenderedDeck())

app.config.errorHandler = (err) => {
  try { posthog.captureException(err) } catch { /* ignore */ }
}

// Prerendered pages (scripts/prerender.js) ship real HTML inside #app. This is
// a plain mount, not SSR hydration: mount() replaces that HTML with the live
// app. Waiting for the initial route means the first client render is the
// same page the HTML shows (home odds table, tracker intro + loading state,
// or the prerendered card via INITIAL_CARD_KEY), so the swap happens within
// one frame with no blank state, no layout jump and no hydration-mismatch
// checks to fail. Until then the static HTML stays on screen.
//
// /meta-decks: the deck list isn't inlined (it would duplicate the body), so
// on a prerendered page we fetch meta-decks-summary.json first and mount once
// it's in; the first render then shows the same list. The prerendered page
// preloads that file (scripts/prerender.js), so it's usually in by now. If the
// fetch fails we mount anyway and the page shows its error state. If it stalls
// we mount after META_DECKS_WAIT_MS anyway: the view shows its loading state
// and fills in when the same request completes.
const META_DECKS_WAIT_MS = 3000
const prerendered = document.getElementById('app')?.hasChildNodes() ?? false
router
  .isReady()
  .then(() =>
    prerendered && router.currentRoute.value.path === '/meta-decks'
      ? settleWithin(loadMetaDeckSummary(), META_DECKS_WAIT_MS)
      : undefined,
  )
  .finally(() => app.mount('#app'))
