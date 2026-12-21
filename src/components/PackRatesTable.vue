<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PackRatesData } from '../types/packRates'
import { buildSetRateTables, formatRate, oneIn } from '../utils/packRateTable'
import RarityBadge from './RarityBadge.vue'

const props = defineProps<{ data: PackRatesData }>()

const setCode = ref(props.data.defaultSet ?? props.data.sets[0]?.code ?? '')
const set = computed(() => props.data.sets.find(s => s.code === setCode.value) ?? props.data.sets[0])
const tables = computed(() => (set.value ? buildSetRateTables(set.value) : null))
const tableList = computed(() => {
  if (!tables.value) return []
  const list = [{ id: 'regular', title: 'Regular pack: rate per card slot', table: tables.value.regular }]
  if (tables.value.rare) list.push({ id: 'rare', title: 'Rare pack (god pack): rate per card', table: tables.value.rare })
  return list
})
</script>

<template>
  <section v-if="set && tables" aria-labelledby="pack-rates-heading" class="space-y-3">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <h2 id="pack-rates-heading" class="text-base font-semibold text-gray-900">
        Pull rates by rarity: {{ set.name }} <span class="text-gray-400 font-normal">({{ set.code }})</span>
        <span
          v-if="set.estimated"
          class="ml-1 align-middle inline-block rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
          title="Not yet in the upstream data: estimated from the in-game Offering Rates"
        >estimated</span>
      </h2>
      <label class="flex items-center gap-2 text-sm text-gray-600 min-w-0 max-w-full">
        <span>Set</span>
        <!-- min-w-0: the longest set name would otherwise widen the page on a 320px phone. -->
        <select
          v-model="setCode"
          class="min-w-0 max-w-full rounded-lg border border-gray-300 px-2 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400"
        >
          <option v-for="s in data.sets" :key="s.code" :value="s.code">
            {{ s.name }} ({{ s.code }}){{ s.estimated ? ' · estimated' : '' }}
          </option>
        </select>
      </label>
    </div>

    <p class="text-xs text-gray-500">
      <template v-for="(p, i) in tables.packTypes" :key="p.name">
        <span v-if="i > 0" aria-hidden="true"> · </span>
        <span class="whitespace-nowrap">{{ p.label }} <span class="font-mono text-gray-700">{{ formatRate(p.appearanceRate) }}</span></span>
        <span v-if="p.name === 'Rare Pack'" class="whitespace-nowrap"> ({{ oneIn(p.appearanceRate) }} packs)</span>
      </template>
    </p>

    <div v-for="t in tableList" :key="t.id" class="overflow-x-auto -mx-1">
      <table class="w-full text-xs sm:text-sm tabular-nums">
        <caption class="text-left text-xs font-semibold text-gray-700 uppercase tracking-wide px-1 pb-1">{{ t.title }}</caption>
        <thead>
          <tr class="border-b border-gray-200 text-gray-500">
            <th scope="col" class="text-left font-medium px-1 py-1">Rarity</th>
            <th v-for="col in t.table.columns" :key="col.label + (col.note ?? '')" scope="col" class="text-right font-medium px-1 py-1 whitespace-nowrap">
              {{ col.label }}<span v-if="col.note" class="block text-[10px] font-normal text-gray-400">{{ col.note }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in t.table.rows" :key="row.key" class="border-b border-gray-100 last:border-0">
            <th scope="row" class="text-left font-normal px-1 py-1">
              <span class="inline-flex items-center gap-1.5">
                <RarityBadge :rarity="row.rarity" class="shrink-0" />
                <span class="text-gray-700 leading-tight">{{ row.label }}</span>
              </span>
            </th>
            <td v-for="(cell, i) in row.cells" :key="i" class="text-right sm:font-mono px-1 py-1 whitespace-nowrap" :class="cell === null ? 'text-gray-300' : 'text-gray-900'">
              {{ cell === null ? '—' : formatRate(cell) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ul v-if="tables.notes.length" class="space-y-1 text-xs text-gray-500">
      <li v-for="note in tables.notes" :key="note" :class="set.estimated && note.startsWith('Estimated') ? 'text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2' : ''">{{ note }}</li>
    </ul>
  </section>
</template>
