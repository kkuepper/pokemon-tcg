import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import TrackerView from './views/TrackerView.vue'
import PrivacyView from './views/PrivacyView.vue'
import MetaDecksView from './views/MetaDecksView.vue'
import DeckPageView from './views/DeckPageView.vue'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/privacy', component: PrivacyView },
    { path: '/tracker', component: TrackerView },
    { path: '/meta-decks', component: MetaDecksView },
    { path: '/meta-decks/:deckSlug', component: DeckPageView },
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
