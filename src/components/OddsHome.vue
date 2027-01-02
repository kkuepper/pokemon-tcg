<script setup lang="ts">
import { computed, inject, onMounted, shallowRef } from 'vue'
import { INITIAL_NOW_KEY } from '../utils/initialCard'
import { isLimitedEventEnded } from '../utils/limitedBattles'
import type { HomeLinksData, PackRatesData } from '../types/packRates'
import { formatRate, isStandardSet, oneIn } from '../utils/packRateTable'
import PackRatesTable from './PackRatesTable.vue'
import RarityBadge from './RarityBadge.vue'

// Home page answer to "pokemon tcg pocket odds / pull rates": the page's H1,
// a short explainer, the per-rarity table and crawlable links to card pages.
// Everything here comes from bundled build data, so it renders before
// cards.json has loaded and is identical in the prerendered HTML. The event banner
// switches to the visitor's clock once the page mounts.
const props = defineProps<{ rates: PackRatesData; links: HomeLinksData }>()

const defaultSet = computed(() => props.rates.sets.find(s => s.code === props.rates.defaultSet) ?? props.rates.sets[0])
// The intro describes the standard layout; say so if the table opens on another one.
const defaultIsStandard = computed(() => (defaultSet.value ? isStandardSet(defaultSet.value) : true))
const rarePackRate = computed(() => defaultSet.value?.packTypes.find(p => p.name === 'Rare Pack')?.appearanceRate ?? null)
const featured = computed(() => props.links.popular[0] ?? null)
const setsWithLinks = computed(() => props.links.sets.filter(s => s.cards.length > 0))
const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
const showLimitedBanner = computed(() => !isLimitedEventEnded(now.value))

onMounted(() => {
  now.value = new Date()
})
</script>

<template>
  <div class="space-y-4">
    <RouterLink
      v-if="showLimitedBanner"
      to="/limited-battles"
      class="block bg-amber-50/90 hover:bg-amber-50 rounded-xl border border-amber-200 px-4 py-3 shadow-sm transition-colors"
    >
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-amber-800">Limited-time event · Jan 1–15, 2027</p>
          <p class="text-sm font-bold text-gray-900">C2 &amp; C1 Limited Battles — Top Simulated Decks &amp; QR Codes</p>
        </div>
        <span class="shrink-0 text-xs font-semibold text-blue-700">Pick a deck →</span>
      </div>
    </RouterLink>
    <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-3">
      <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Pokémon TCG Pocket Pull Rates &amp; God Pack Odds</h1>
      <p class="text-sm text-gray-600">
        In a standard 5-card pack, cards 1–3 are Commons and cards 4 and 5 are the rare slots<template v-if="defaultIsStandard">, with the rates below</template><template v-else-if="defaultSet">; the table below opens on {{ defaultSet.name }}, a {{ defaultSet.packTypes[0].cards }}-card pack with its own layout</template>.
        <template v-if="rarePackRate !== null">
          About {{ oneIn(rarePackRate) }} packs ({{ formatRate(rarePackRate) }}) is a rare “god pack” where every card is an Art Rare or rarer.
        </template>
        The odds for one specific card are its rarity's rate ÷ the number of cards of that rarity in the pack:
        <a href="#find-a-card" class="text-blue-700 underline hover:text-blue-800">pick a card</a><template v-if="featured">
          (for example <RouterLink :to="featured.path" class="text-blue-700 underline hover:text-blue-800">{{ featured.name }}</RouterLink>)</template>
        to see its exact odds per pack.
      </p>
      <PackRatesTable :data="rates" />
    </div>

    <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-3">
      <h2 class="text-sm font-semibold text-gray-700 uppercase tracking-wide">Popular cards</h2>
      <ul class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
        <li v-for="card in links.popular" :key="card.id">
          <RouterLink :to="card.path" class="flex items-center gap-2 py-1 text-sm text-gray-800 hover:text-blue-700">
            <RarityBadge :rarity="card.rarity" class="shrink-0" />
            <span class="font-medium truncate">{{ card.name }}</span>
            <span class="ml-auto shrink-0 text-xs text-gray-400">{{ card.setName }}</span>
          </RouterLink>
        </li>
      </ul>
      <details class="group">
        <summary class="cursor-pointer text-sm font-medium text-gray-700 hover:text-blue-700">Card odds by set</summary>
        <ul class="mt-2 space-y-1.5 text-sm">
          <li v-for="set in setsWithLinks" :key="set.code">
            <span class="text-gray-500">{{ set.name }}:</span>
            <template v-for="(card, i) in set.cards" :key="card.id">
              <span v-if="i > 0" class="text-gray-300">, </span>
              <RouterLink :to="card.path" class="text-blue-700 hover:underline">{{ card.name }}</RouterLink>
            </template>
          </li>
        </ul>
      </details>
    </div>
  </div>
</template>
