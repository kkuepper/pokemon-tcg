<script setup lang="ts">
// One legal deck card on /limited-battles: rank, simulated win rate + 95%
// margin, F2P pack cost (or remaining packs for tracked collections),
// expandable 20-card grid and scannable in-game QR deck code.
import { computed, ref } from 'vue'
import DeckQr from './DeckQr.vue'
import { LIMITED_DECKS, LIMITED_SIMULATION, type LimitedDeck, type LimitedMatchup } from '../data/limitedBattles'
import {
  cardSetOf,
  deckSetsLabel,
  formatPacksRounded,
  limitedDeckQrFileName,
  limitedDeckRows,
  roundToFivePacks,
} from '../utils/limitedBattles'
import { cardPath, type MissionDeckCost } from '../utils/stepUpMissions'
import { cardImagePath } from '../utils/cardImage'
import { TYPE_PILL } from '../utils/typeColors'

const props = defineProps<{
  deck: LimitedDeck
  rank: number
  evenWith?: number[]
  payload: string
  cost: MissionDeckCost | null
  defaultOpen?: boolean
}>()

const open = ref(Boolean(props.defaultOpen))
const rows = computed(() => limitedDeckRows(props.deck))
const sets = computed(() => deckSetsLabel(props.deck))
const base = import.meta.env.BASE_URL

const winPct = computed(() => (props.deck.winRate * 100).toFixed(1))
const ciPct = computed(() => (props.deck.ci95 * 100).toFixed(1))

const costSummary = computed(() => {
  if (!props.cost) return null
  if (props.cost.missing) {
    const rem = roundToFivePacks(props.cost.missing.packs)
    return rem === 0
      ? { primary: 'You probably have all the cards', secondary: `F2P from scratch: ${formatPacksRounded(props.cost.scratch.packs)}` }
      : { primary: `~${rem} packs still needed`, secondary: `F2P from scratch: ${formatPacksRounded(props.cost.scratch.packs)}` }
  }
  return { primary: formatPacksRounded(props.cost.scratch.packs), secondary: `Sets: ${sets.value.join(' + ')}` }
})

const rateTone = computed(() => {
  if (props.deck.winRate >= 0.6) return 'bg-emerald-50 text-emerald-800 border-emerald-200'
  if (props.deck.winRate >= 0.5) return 'bg-blue-50 text-blue-800 border-blue-200'
  return 'bg-amber-50 text-amber-800 border-amber-200'
})

const listedDeckIds = new Set(LIMITED_DECKS.map((d) => d.id))

function matchupLabel(m: LimitedMatchup): string {
  const suffix = listedDeckIds.has(m.id) ? '' : ' (not listed)'
  return m.name + suffix + ' (' + pct(m.winRate) + ')'
}

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`
}
</script>

<template>
  <article class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
    <!-- Always-visible summary header (mobile-first) -->
    <button
      type="button"
      class="w-full text-left p-4 hover:bg-gray-50/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      :aria-expanded="open"
      @click="open = !open"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="inline-flex items-center justify-center rounded-md bg-gray-900 px-1.5 py-0.5 text-xs font-bold text-white tabular-nums">#{{ rank }}</span>
            <h2 class="text-base sm:text-lg font-bold text-gray-900 leading-snug">{{ deck.name }}</h2>
          </div>
          <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span class="rounded-full px-2 py-0.5 font-semibold" :class="TYPE_PILL[deck.energy]">{{ deck.energy }}</span>
            <span v-if="deck.tag" class="rounded-full bg-purple-50 border border-purple-200 px-2 py-0.5 font-semibold text-purple-800">{{ deck.tag }}</span>
            <span class="text-gray-500 tabular-nums">{{ deck.favMatchups }}/{{ LIMITED_SIMULATION.opponentsPerDeck }} favorable matchups</span>
            <span v-if="evenWith?.length" class="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">Roughly even with {{ evenWith.map(n => '#' + n).join(', ') }}</span>
          </div>
        </div>

        <div class="shrink-0 text-right">
          <div class="inline-flex flex-col items-end rounded-lg border px-2.5 py-1" :class="rateTone">
            <span class="text-lg font-bold leading-none tabular-nums">{{ winPct }}%</span>
            <span class="mt-0.5 text-[10px] font-medium opacity-80 tabular-nums">±{{ ciPct }}% sim</span>
          </div>
        </div>
      </div>

      <div class="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-gray-600">
        <span v-if="costSummary" class="font-medium text-gray-800">
          {{ costSummary.primary }}
          <span class="font-normal text-gray-500"> · {{ costSummary.secondary }}</span>
        </span>
        <span v-else class="text-gray-400">Sets: {{ sets.join(' + ') }}</span>

        <span class="font-medium text-blue-700 inline-flex items-center gap-1">
          {{ open ? 'Hide list & QR' : 'Cards & QR code' }}
          <span aria-hidden="true">{{ open ? '▴' : '▾' }}</span>
        </span>
      </div>

      <p class="mt-2 text-xs text-gray-500 leading-relaxed">
        <span class="font-medium text-gray-700">{{ deck.favMatchups > 0 ? 'Strong vs:' : 'Best vs:' }}</span>
        {{ deck.bestMatchups.map(matchupLabel).join(', ') }}
        <span class="mx-1 text-gray-300">·</span>
        <span class="font-medium text-gray-700">Tough vs:</span>
        {{ deck.worstMatchups.map(matchupLabel).join(', ') }}
      </p>
      <span v-if="deck.credit" class="mt-1 block text-xs text-gray-500">
        {{ deck.credit.kind === 'inspired' ? 'Inspired by' : 'Deck list from' }}
        {{ deck.credit.links.map(l => l.label).join(' and ') }}<template v-if="deck.credit.kind === 'inspired'">; Trainers chosen by us</template>
      </span>
    </button>

    <!-- Expandable 20-card list, strategy, and QR deck code -->
    <div v-if="open" class="border-t border-gray-100 p-4 space-y-4">
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_220px] gap-4 items-start">
        <div class="space-y-4">
          <div class="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2.5 text-sm text-gray-800">
            <p class="text-[10px] font-semibold uppercase tracking-wide text-blue-800">How it plays</p>
            <p class="mt-0.5">{{ deck.strategy }}</p>
            <p v-if="deck.variantsNote" class="mt-1.5">{{ deck.variantsNote }}</p>
            <p v-if="deck.credit" class="mt-1.5 text-xs text-gray-600">
              {{ deck.credit.text }}
              <template v-for="(link, idx) in deck.credit.links" :key="link.url"><span v-if="idx > 0"> and </span><a
                :href="link.url" target="_blank" rel="noopener noreferrer"
                class="text-blue-700 underline hover:text-blue-800"
              >{{ link.label }}</a></template>{{ deck.credit.suffix }}
            </p>
          </div>

          <div v-for="group in [
            { label: 'Pokémon', items: rows.pokemon },
            { label: 'Trainers', items: rows.trainers },
          ]" :key="group.label">
            <p class="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
              {{ group.label }} ({{ group.items.reduce((n, r) => n + r.copies, 0) }})
            </p>
            <ul class="grid grid-cols-3 sm:grid-cols-5 gap-2">
              <li v-for="r in group.items" :key="r.card.id">
                <component
                  :is="r.card.promo ? 'div' : 'RouterLink'"
                  :to="r.card.promo ? undefined : cardPath(r.card)"
                  class="block group"
                >
                  <div class="relative aspect-[367/512] rounded-lg overflow-hidden bg-gray-100 border border-gray-200">
                    <img
                      v-if="!r.card.promo"
                      :src="base + cardImagePath(r.card.id)"
                      :alt="r.card.name"
                      loading="lazy"
                      class="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                    />
                    <div v-else class="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-emerald-50/70">
                      <span class="text-xs font-semibold text-gray-800 leading-tight">{{ r.card.name }}</span>
                      <span class="mt-1 text-[10px] text-emerald-700">Shop card</span>
                    </div>
                    <span class="absolute top-1 left-1 flex gap-0.5">
                      <span
                        v-if="!r.card.promo"
                        class="rounded bg-gray-900/80 px-1 text-[10px] font-semibold text-white"
                      >{{ cardSetOf(r.card.id) }}</span>
                      <span
                        v-if="r.card.promo"
                        class="rounded bg-emerald-700/90 px-1 text-[10px] font-semibold text-white"
                      >Free</span>
                    </span>
                    <span class="absolute bottom-1 right-1 rounded bg-gray-900/85 px-1.5 text-xs font-semibold text-white tabular-nums">×{{ r.copies }}</span>
                  </div>
                  <p class="mt-0.5 text-[11px] leading-tight text-gray-800 truncate" :class="r.card.promo ? '' : 'group-hover:text-blue-700'">{{ r.card.name }}</p>
                  <p class="text-[10px] leading-tight text-gray-500 tabular-nums">{{ r.card.id }}</p>
                </component>
              </li>
            </ul>
          </div>

          <p class="text-[11px] text-gray-500">
            Simulated record: {{ deck.wins.toLocaleString() }}–{{ deck.losses.toLocaleString() }}–{{ deck.draws }} ({{ deck.games.toLocaleString() }} games, 95% margin ±{{ ciPct }}%).
            <span class="font-semibold text-emerald-700">Free</span> = Promo-A Shop card (included in the event’s allowed exceptions).
          </p>
        </div>

        <div class="lg:sticky lg:top-4">
          <DeckQr :payload="payload" :label="`Deck code QR for ${deck.name}`" :file-name="limitedDeckQrFileName(deck)" />
          <p class="mt-2 text-xs text-gray-700">
            <strong>How to scan:</strong> Build New › Scan Code in the game, or save the image and scan it on the same phone.
            Energy: <strong>{{ deck.energy }}</strong>.
          </p>
        </div>
      </div>
    </div>
  </article>
</template>
