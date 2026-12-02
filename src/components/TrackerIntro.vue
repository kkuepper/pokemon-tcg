<script setup lang="ts">
import { computed } from 'vue'
import { SET_SUMMARY } from '../utils/oddsData'

// Tracker page H1 + intro. Uses only bundled build data (src/data/setSummary.json),
// so the prerendered HTML and the live page render it identically.
const totalCards = computed(() => SET_SUMMARY.reduce((n, s) => n + s.cards, 0))
</script>

<template>
  <section class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-2">
    <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Pokémon TCG Pocket Collection Tracker</h1>
    <p class="text-sm text-gray-600">
      Tick off the cards you've pulled in all {{ SET_SUMMARY.length }} Pokémon TCG Pocket booster sets
      ({{ totalCards.toLocaleString('en-US') }} cards). The tracker shows your completion per set, the best pack
      to open for the cards you're still missing and how many packs a set takes to finish. Your collection is
      saved in this browser; sign in with Google to sync it across devices. For pull rates by rarity, see the
      <RouterLink to="/" class="text-blue-700 underline hover:text-blue-800">pack odds</RouterLink>.
    </p>
    <details>
      <summary class="cursor-pointer text-sm font-medium text-gray-700 hover:text-blue-700">All sets and card counts</summary>
      <ul class="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-sm">
        <li v-for="set in SET_SUMMARY" :key="set.code">
          <RouterLink :to="{ hash: `#set-${set.code}` }" class="text-blue-700 hover:underline">{{ set.name }}</RouterLink>
          <span class="text-gray-400"> ({{ set.code }}) · {{ set.cards }} cards</span>
        </li>
      </ul>
    </details>
  </section>
</template>
