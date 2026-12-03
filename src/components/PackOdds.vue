<script setup lang="ts">
import { computed } from 'vue'
import { isMissionReward, type Card } from '../types/card'
import { formatPct } from '../utils/odds'
import { useOddsViewEvent } from '../composables/useOddsViewEvent'

const props = defineProps<{ card: Card }>()

// card_odds_viewed, once per card while this panel shows it (mission rewards have no odds).
useOddsViewEvent(() => (isMissionReward(props.card) ? null : props.card))

const slot4Pct = computed(() => formatPct(props.card.slot4Rate))
const slot5Pct = computed(() => formatPct(props.card.slot5Rate))
const perPackPct = computed(() => formatPct(props.card.perPackRate))
const rarePct = computed(() => formatPct(props.card.rarePackContrib))
const hasRarePack = computed(() => props.card.rarePackContrib > 0)
const isCommon = computed(() => props.card.rarity === 'C')
// Deluxe sets: one row per card position the card can appear in.
const slotRows = computed(() =>
  Object.entries(props.card.slotRates ?? {})
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([slot, rate]) => ({ slot, pct: formatPct(rate) }))
)
const isExtraCardOnly = computed(() =>
  slotRows.value.length === 0 && props.card.slot4Rate === 0 && props.card.slot5Rate === 0 && props.card.perPackRate > 0
)
</script>

<template>
  <div v-if="isMissionReward(card)" class="space-y-2">
    <h3 class="text-sm font-semibold text-gray-700 uppercase tracking-wide">Per-Pack Probability</h3>
    <p class="text-sm text-gray-600">
      Mission reward. This card isn't in a booster pack, so it has no pull rate.
      You can still mark it owned in the tracker.
    </p>
  </div>
  <div v-else class="space-y-4">
    <h3 class="text-sm font-semibold text-gray-700 uppercase tracking-wide">Per-Pack Probability</h3>

    <!-- Big number -->
    <div class="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl p-4 text-center">
      <p class="text-4xl font-bold text-blue-700 tabular-nums">{{ perPackPct }}</p>
      <p class="text-sm text-gray-500 mt-1">chance per pack opening</p>
    </div>

    <!-- Slot breakdown -->
    <div class="space-y-2">
      <template v-if="slotRows.length">
        <div v-for="row in slotRows" :key="row.slot" class="flex justify-between text-sm">
          <span class="text-gray-600">Card {{ row.slot }}</span>
          <span class="font-mono font-medium">{{ row.pct }}</span>
        </div>
      </template>

      <template v-else-if="isCommon">
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">Slots 1–3 (C pool)</span>
          <span class="font-mono font-medium">{{ perPackPct }}</span>
        </div>
      </template>

      <template v-else-if="isExtraCardOnly">
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">Extra card (Regular Pack +1)</span>
          <span class="font-mono font-medium">via +1 bonus pack</span>
        </div>
        <p class="text-xs text-gray-400">Appears only as the bonus extra card when you're lucky to receive a +1 pack.</p>
      </template>

      <template v-else>
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">Slot 4</span>
          <span class="font-mono font-medium">{{ slot4Pct }}</span>
        </div>
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">Slot 5</span>
          <span class="font-mono font-medium">{{ slot5Pct }}</span>
        </div>
      </template>

      <template v-if="hasRarePack">
        <div class="border-t border-gray-100 pt-2 flex justify-between text-sm">
          <span class="text-gray-600">Rare (god) Pack contribution <span class="text-xs text-gray-400">(0.05%)</span></span>
          <span class="font-mono font-medium text-amber-600">+{{ rarePct }}</span>
        </div>
      </template>
    </div>

    <p v-if="card.perPackRate === 0" class="text-xs text-gray-400 italic">
      This card is not obtainable through regular pack pulls.
    </p>

    <p v-if="card.ratesEstimated" class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
      <span class="font-semibold">Estimated.</span>
      Official pull rates for {{ card.setName }} aren't published yet. These numbers are
      estimated from the in-game Offering Rates, with carry-over where a slot wasn't shown,
      and will be updated once the real rates are available.
    </p>
  </div>
</template>
