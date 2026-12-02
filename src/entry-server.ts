// Build-time renderer for scripts/prerender.js (loaded through Vite's
// ssrLoadModule, so .vue files, Tailwind classes and import.meta.env.BASE_URL
// resolve exactly as in the client bundle).
//
// It renders the real App.vue, TrackerView and MetaDecksView routes, in the state the browser's first render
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
import type { Card } from './types/card'
import type { MetaDeckSummary } from './types/metaDeck'
import { INITIAL_CARD_KEY, INITIAL_META_DECKS_KEY } from './utils/initialCard'

export { prerenderedCardScript, prerenderedMetaDecksScript } from './utils/initialCard'

// Same paths as router.ts so RouterLinks resolve identically. The privacy
// page isn't prerendered, so it renders nothing here.
const Empty = defineComponent({ render: () => null })

/**
 * @param card       card pages: the card App.vue shows on its first render
 * @param metaDecks  /meta-decks: the deck list summary the page is built with
 *                   (inlined into the HTML for the client, see prerender.js)
 * /tracker renders its loading state (cards.json not loaded, nothing owned)
 * below its intro, exactly as the browser's first render does.
 */
export async function render(
  path: string,
  card: Card | null = null,
  { metaDecks = null }: { metaDecks?: MetaDeckSummary | null } = {},
): Promise<string> {
  const router = createRouter({
    history: createMemoryHistory(import.meta.env.BASE_URL),
    routes: [
      { path: '/privacy', component: Empty },
      { path: '/tracker', component: TrackerView },
      { path: '/meta-decks', component: MetaDecksView },
      { path: '/:slug?', component: App },
    ],
  })
  const app = createSSRApp({ render: () => h(RouterView) })
  app.use(router)
  app.provide(INITIAL_CARD_KEY, card)
  app.provide(INITIAL_META_DECKS_KEY, metaDecks)
  await router.push(path)
  await router.isReady()
  return renderToString(app)
}
