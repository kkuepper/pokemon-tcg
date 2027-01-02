import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import TrackerView from './views/TrackerView.vue'
import PrivacyView from './views/PrivacyView.vue'
import MetaDecksView from './views/MetaDecksView.vue'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/privacy', component: PrivacyView },
    { path: '/tracker', component: TrackerView },
    { path: '/meta-decks', component: MetaDecksView },
    // Own chunk: the QR generator and deck-code encoder only load on deck pages.
    // main.ts mounts after router.isReady(), which waits for this import, so a
    // prerendered deck page still swaps in within one frame. The prerender
    // (entry-server.ts) imports the view directly.
    { path: '/meta-decks/:deckSlug', component: () => import('./views/DeckPageView.vue') },
    // Own chunk too (deck codes for the mission decks); prerendered like /tracker.
    { path: '/step-up-missions', component: () => import('./views/StepUpMissionsView.vue') },
    { path: '/limited-battles', component: () => import('./views/LimitedBattlesView.vue') },
    { path: '/:slug?', component: App },
  ],
  // Opening a card (search, home page links) shows its odds from the top;
  // back/forward restores the old position, #find-a-card jumps to the search.
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash }
    if (to.path !== from.path) return { top: 0 }
    return false
  },
})
