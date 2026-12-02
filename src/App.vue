<script setup lang="ts">
import { computed, inject, ref, watch, watchEffect } from 'vue'
import posthog from 'posthog-js'
import { useRoute, useRouter } from 'vue-router'
import { isMissionReward, type Card } from './types/card'
import { useCardDb } from './composables/useCardDb'
import { useTracker } from './composables/useTracker'
import { cardToSlug, slugToId } from './utils/slug'
import { applyPageMeta, metaForAppRoute } from './utils/pageMeta'
import { INITIAL_CARD_KEY, initialCardForSlug } from './utils/initialCard'
import { HOME_LINKS, PACK_RATES } from './utils/oddsData'
import CardSearch from './components/CardSearch.vue'
import CardDetail from './components/CardDetail.vue'
import PackOdds from './components/PackOdds.vue'
import MultiPackSimulator from './components/MultiPackSimulator.vue'
import CompleteTheSet from './components/CompleteTheSet.vue'
import AuthButton from './components/AuthButton.vue'
import SiteFooter from './components/SiteFooter.vue'
import OddsHome from './components/OddsHome.vue'

const route = useRoute()
const router = useRouter()
// On a prerendered card page the card is known before cards.json loads (see
// utils/initialCard.ts), so the first render already shows its odds.
const selectedCard = ref<Card | null>(initialCardForSlug(route.params.slug, inject(INITIAL_CARD_KEY, null)))
const targetPct = ref(50)
const { cards, loading, search, setFilter, packFilter, rarityFilter, setNames } = useCardDb()
const { isOwned, toggle } = useTracker()
const showRightColumn = computed(() => !!selectedCard.value || !!setFilter.value)

// Resolve card from URL once DB is loaded (handles direct URL load)
watch(
  () => loading.value,
  (isLoading) => {
    if (!isLoading && route.params.slug) {
      const id = slugToId(route.params.slug as string)
      selectedCard.value = cards.value.find(c => c.id.toLowerCase() === id) ?? null
    }
  },
  { immediate: true }
)

// Sync selectedCard when user navigates back/forward
watch(
  () => route.params.slug,
  (newSlug) => {
    if (!newSlug) {
      selectedCard.value = null
      search.value = ''
      setFilter.value = ''
      packFilter.value = ''
      rarityFilter.value = []
      return
    }
    const id = slugToId(newSlug as string)
    selectedCard.value = cards.value.find(c => c.id.toLowerCase() === id) ?? null
  }
)

function toggleFromPanel(card: Card) {
  const newOwned = !isOwned(card.id)
  toggle(card.id, 'panel')
  posthog.capture('card_collected_toggled', { card_id: card.id, owned: newOwned, source: 'panel' })
}

function onCardSelect(card: Card) {
  if (card.id === selectedCard.value?.id) {
    selectedCard.value = null
    router.push('/')
    return
  }
  selectedCard.value = card
  router.push({ params: { slug: cardToSlug(card) } })
}

// On a card URL the prerendered tags already describe that card. While
// cards.json loads (or if it fails) selectedCard is null: leave them alone
// instead of switching to the homepage tags. Only a slug-less route gets HOME_META.
watchEffect(() => {
  if (typeof document === 'undefined') return // build-time prerender writes the head itself
  const meta = metaForAppRoute({ slug: route.params.slug, selectedCard: selectedCard.value })
  if (meta) applyPageMeta(meta)
})
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <!-- Header. The site name is not a heading: each page's H1 is its content
         (the odds heading on home, the card name on a card page). -->
    <header class="bg-white border-b border-gray-200 shadow-sm">
      <div class="max-w-6xl mx-auto px-4 py-3 sm:py-4 flex flex-wrap sm:flex-nowrap items-start justify-between gap-x-4 gap-y-2">
        <div class="order-1 sm:mr-auto">
          <p class="text-lg sm:text-xl font-bold text-gray-900">
            <RouterLink to="/" class="hover:text-blue-600 transition-colors">
              Pokémon TCG Pocket Odds
            </RouterLink>
          </p>
          <p class="hidden sm:block text-sm text-gray-500 mt-0.5">
            Pack odds and pull rates for every card: find out how likely you are to pull a specific card from a booster pack.
          </p>
        </div>
        <nav class="order-3 sm:order-2 w-full sm:w-auto flex items-center gap-1 text-sm font-medium sm:mt-1">
          <RouterLink
            to="/tracker"
            class="px-2.5 sm:px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
          >Tracker</RouterLink>
          <RouterLink
            to="/meta-decks"
            class="px-2.5 sm:px-3 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
          >Meta Decks</RouterLink>
          <RouterLink
            to="/"
            class="px-2.5 sm:px-3 py-1.5 rounded-lg bg-blue-600 text-white"
          >Pack Odds</RouterLink>
        </nav>
        <!-- Fixed-size slot: the button only appears once Firebase auth has
             resolved (never in the prerendered HTML), so reserving its space
             keeps the header from shifting. Beside the site name on phones. -->
        <div class="order-2 sm:order-3 h-8 min-w-[5.5rem] flex justify-end sm:mt-1">
          <AuthButton />
        </div>
      </div>
    </header>

    <main class="max-w-6xl mx-auto px-4 py-6">
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

        <!-- Left column: Search (sticky on large screens). Below the answer on
             small screens, so the first screen on a phone shows odds. -->
        <div id="find-a-card" class="order-2 lg:order-none scroll-mt-4 bg-white rounded-xl border border-gray-200 p-4 shadow-sm lg:sticky lg:top-6">
          <h2 class="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Find a Card</h2>
          <CardSearch
            :selected-id="selectedCard?.id"
            @select="onCardSelect"
          />
        </div>

        <!-- Middle column: Card detail + Pack odds, or the per-rarity odds page.
             First on small screens. Takes the right column's space when that is empty. -->
        <div class="order-1 lg:order-none space-y-4" :class="{ 'lg:col-span-2': !showRightColumn }">
          <template v-if="selectedCard">
            <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
              <h2 class="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Selected Card</h2>
              <CardDetail :card="selectedCard" :heading-level="1" :collected="isOwned(selectedCard.id)" @toggle-collected="toggleFromPanel(selectedCard)" />
            </div>
            <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
              <PackOdds :card="selectedCard" />
            </div>
            <p class="text-sm">
              <RouterLink to="/" class="text-blue-700 hover:underline">← Pull rates by rarity for every set</RouterLink>
            </p>
          </template>
          <OddsHome v-else :rates="PACK_RATES" :links="HOME_LINKS" />
        </div>

        <!-- Right column: Multi-pack simulator + Complete the Set -->
        <div v-if="showRightColumn" class="order-3 lg:order-none space-y-4">
          <div v-if="selectedCard" class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
            <MultiPackSimulator
              :per-pack-rate="selectedCard.perPackRate"
              :rarity="selectedCard.rarity"
              :mission="isMissionReward(selectedCard)"
              v-model:target-pct="targetPct"
            />
          </div>
          <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
            <CompleteTheSet
              :set="selectedCard?.set ?? setFilter"
              :set-name="selectedCard?.setName ?? setNames[setFilter]"
              :target-pct="targetPct"
            />
          </div>
        </div>

      </div>
    </main>

    <SiteFooter />
  </div>
</template>
