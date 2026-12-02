// Build-time renderer for scripts/prerender.js (loaded through Vite's
// ssrLoadModule, so .vue files, Tailwind classes and import.meta.env.BASE_URL
// resolve exactly as in the client bundle).
//
// It renders the real App.vue route, in the state the browser's first render
// will have: cards.json not loaded yet, nothing tracked, signed out, and for a
// card page the prerendered card already selected (INITIAL_CARD_KEY). The
// client mounts over this HTML (see main.ts), and because both renders start
// from the same state the swap is invisible. The cookie banner (Root.vue) is
// left out: whether it shows depends on the visitor's stored choice.
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import App from './App.vue'
import type { Card } from './types/card'
import { INITIAL_CARD_KEY } from './utils/initialCard'

export { prerenderedCardScript } from './utils/initialCard'

// Same paths as router.ts so RouterLinks to them resolve identically. Their
// views aren't prerendered (and touch browser APIs), so they render nothing.
const Empty = defineComponent({ render: () => null })

export async function render(path: string, card: Card | null = null): Promise<string> {
  const router = createRouter({
    history: createMemoryHistory(import.meta.env.BASE_URL),
    routes: [
      { path: '/privacy', component: Empty },
      { path: '/tracker', component: Empty },
      { path: '/meta-decks', component: Empty },
      { path: '/:slug?', component: App },
    ],
  })
  const app = createSSRApp({ render: () => h(RouterView) })
  app.use(router)
  app.provide(INITIAL_CARD_KEY, card)
  await router.push(path)
  await router.isReady()
  return renderToString(app)
}
