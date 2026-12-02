import { createApp } from 'vue'
import './style.css'
import Root from './Root.vue'
import { router } from './router'
import posthog from 'posthog-js'
import { hasAnalyticsConsent, installGaPageViews, loadAnalytics } from './analytics'
import { INITIAL_CARD_KEY, INITIAL_META_DECKS_KEY, readPrerenderedCard, readPrerenderedMetaDecks } from './utils/initialCard'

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
app.provide(INITIAL_META_DECKS_KEY, readPrerenderedMetaDecks())

app.config.errorHandler = (err) => {
  try { posthog.captureException(err) } catch { /* ignore */ }
}

// Prerendered pages (scripts/prerender.js) ship real HTML inside #app. This is
// a plain mount, not SSR hydration: mount() replaces that HTML with the live
// app. Waiting for the initial route means the first client render is the
// same page the HTML shows (home odds table, tracker intro + loading state,
// the prerendered card via INITIAL_CARD_KEY, or the meta deck list via
// INITIAL_META_DECKS_KEY), so the swap happens within one frame with no blank
// state, no layout jump and no hydration-mismatch checks to fail. Until then
// the static HTML stays on screen.
router.isReady().finally(() => app.mount('#app'))
