// Build-time renderer for scripts/prerender.js (loaded through Vite's
// ssrLoadModule, so .vue files, Tailwind classes and import.meta.env.BASE_URL
// resolve exactly as in the client bundle).
//
// It renders the real App.vue, TrackerView, MetaDecksView and StepUpMissionsView routes, in the state the browser's first render
// will have: cards.json not loaded yet, nothing tracked, signed out, and for a
// card page the prerendered card already selected (INITIAL_CARD_KEY). The
// client mounts over this HTML (see main.ts), and because both renders start
// from the same state the swap is invisible. The cookie banner (Root.vue) is
// left out: whether it shows depends on the visitor's stored choice.
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import App from './App.vue'
import TrackerView from './views/TrackerView.vue'
import MetaDecksView from './views/MetaDecksView.vue'
import DeckPageView from './views/DeckPageView.vue'
import StepUpMissionsView from './views/StepUpMissionsView.vue'
import LimitedBattlesView from './views/LimitedBattlesView.vue'
import type { Card } from './types/card'
import type { MetaDeckSummary } from './types/metaDeck'
import type { DeckPageData } from './types/deckPage'
import { INITIAL_CARD_KEY, INITIAL_DECK_PAGE_KEY, INITIAL_META_DECKS_KEY, INITIAL_NOW_KEY } from './utils/initialCard'

export { prerenderedCardScript, prerenderedDeckScript } from './utils/initialCard'
/** Deck page title, description and path (scripts/prerender.js writes them into the head). */
export { deckPageMeta } from './utils/deckPageMeta'
/** /meta-decks title and description for the build date (scripts/prerender.js writes them into the head). */
export { metaDecksMeta } from './utils/metaDecksMeta'

// Same paths as router.ts so RouterLinks resolve identically. The privacy
// page isn't prerendered, so it renders nothing here.
const Empty = defineComponent({ render: () => null })

/**
 * @param card       card pages: the card App.vue shows on its first render
 * @param metaDecks  /meta-decks: the deck list summary the page is built with
 *                   (the client fetches the same file before mounting, see main.ts)
 * @param now        /meta-decks: build time (ms) deciding which free cards and
 *                   rentals are live; defaults to this module's __BUILD_TIME__
 * @param deckPage   /meta-decks/<slug>: that page's data (inlined for the client, see prerenderedDeckScript)
 * /tracker renders its loading state (cards.json not loaded, nothing owned)
 * below its intro, exactly as the browser's first render does. /step-up-missions
 * renders with no saved progress and its costs still loading, the same way.
 */
export async function render(
  path: string,
  card: Card | null = null,
  {
    metaDecks = null,
    now = null,
    deckPage = null,
  }: { metaDecks?: MetaDeckSummary | null; now?: number | null; deckPage?: DeckPageData | null } = {},
): Promise<string> {
  const router = createRouter({
    history: createMemoryHistory(import.meta.env.BASE_URL),
    routes: [
      { path: '/privacy', component: Empty },
      { path: '/tracker', component: TrackerView },
      { path: '/meta-decks', component: MetaDecksView },
      { path: '/meta-decks/:deckSlug', component: DeckPageView },
      { path: '/step-up-missions', component: StepUpMissionsView },
      { path: '/limited-battles', component: LimitedBattlesView },
      { path: '/:slug?', component: App },
    ],
  })
  const app = createSSRApp({ render: () => h(RouterView) })
  app.use(router)
  app.provide(INITIAL_CARD_KEY, card)
  app.provide(INITIAL_META_DECKS_KEY, metaDecks)
  app.provide(INITIAL_NOW_KEY, now)
  app.provide(INITIAL_DECK_PAGE_KEY, deckPage)
  await router.push(path)
  await router.isReady()
  return renderToString(app)
}
