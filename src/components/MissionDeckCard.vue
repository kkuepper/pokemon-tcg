<script setup lang="ts">
// One custom mission deck on /step-up-missions: honest "custom build" label,
// the mission tasks its list meets, F2P cost (from scratch, and for what a
// tracked collection is missing), the 20-card list and an in-game deck code.
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import DeckQr from './DeckQr.vue'
import {
  C2_TASK_MIN,
  CUSTOM_DECK_LABEL,
  EXPERT_BATTLES,
  type MissionDeck,
} from '../data/stepUpMissions'
import { cardPath, checkDeck, deckCoverage, deckQrFileName, deckRows, isC2, type DeckRow, type MissionDeckCost } from '../utils/stepUpMissions'
import { formatFreeTime } from '../utils/deckCost'
import { energyLabel } from '../utils/deckPage'
import { roundPacks } from '../utils/metaDecksMeta'
import { cardImagePath } from '../utils/cardImage'
import { TYPE_PILL } from '../utils/typeColors'

const props = defineProps<{
  deck: MissionDeck
  payload: string
  /** null while cards.json loads (and in the prerendered HTML). */
  cost: MissionDeckCost | null
  costError?: boolean
  /** Show the tracked-collection cost (enough cards tracked). */
  showMissing: boolean
}>()

const check = computed(() => checkDeck(props.deck))
const coverage = computed(() => deckCoverage(props.deck))
const rows = computed(() => deckRows(props.deck))
const pokemon = computed(() => rows.value.filter(r => r.card.category === 'pokemon'))
const trainers = computed(() => rows.value.filter(r => r.card.category === 'trainer'))
const copies = (list: DeckRow[]) => list.reduce((s, r) => s + r.copies, 0)
const coveredBattles = computed(() => EXPERT_BATTLES.filter(b => coverage.value.battles.includes(b.id)))

/** Copies of each card covered by free sources (shop, missions). */
const freeById = computed(() => new Map((props.cost?.scratch.rows ?? []).map(r => [r.key, r.free])))

const badges = computed(() => {
  const c = check.value
  const out: { label: string; ok: boolean }[] = []
  if (c.singleType) out.push({ label: `Only ${c.singleType} Pokémon`, ok: true })
  out.push({ label: c.exCount === 0 ? 'No Pokémon ex' : `${c.exCount} Pokémon ex`, ok: c.exCount === 0 })
  out.push({ label: c.stadiumCount === 0 ? 'No Stadium' : 'Has a Stadium', ok: c.stadiumCount === 0 })
  out.push({ label: `${c.c2Count} Silver Ocean cards`, ok: c.c2Count >= C2_TASK_MIN })
  return out
})

const bestPack = computed(() => {
  const s = props.cost?.scratch
  return s?.bestPack?.label ?? null
})

function about(n: number): string {
  return isFinite(n) ? `about ${roundPacks(n).toLocaleString('en-US')}` : '—'
}
function imageUrl(id: string): string {
  return `${import.meta.env.BASE_URL}${cardImagePath(id)}`
}
</script>

<template>
  <article :id="`deck-${deck.id}`" class="scroll-mt-4" :aria-labelledby="`deck-${deck.id}-title`">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 :id="`deck-${deck.id}-title`" class="text-lg font-semibold text-gray-900 text-pretty">{{ deck.name }}</h3>
        <p class="text-sm text-gray-600 mt-0.5">{{ deck.summary }}</p>
      </div>
      <span class="shrink-0 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
        {{ CUSTOM_DECK_LABEL }}
      </span>
    </div>

    <ul class="mt-2 flex flex-wrap gap-1.5 text-xs" aria-label="Mission conditions this list meets">
      <li
        v-for="b in badges"
        :key="b.label"
        class="rounded-full border px-2 py-0.5 font-medium"
        :class="b.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-gray-200 bg-gray-50 text-gray-600'"
      >
        <span aria-hidden="true">{{ b.ok ? '✓ ' : '· ' }}</span>{{ b.label }}
      </li>
      <li class="rounded-full border border-gray-200 bg-white px-2 py-0.5 font-medium text-gray-700">Energy: {{ energyLabel(deck.energy) }}</li>
    </ul>
    <p v-if="coveredBattles.length" class="mt-2 text-sm text-gray-800">
      <strong>Clears 4 tasks (5 with a 3–0 win) on:</strong>
      <template v-for="(b, i) in coveredBattles" :key="b.id">
        {{ i ? ' and ' : ' ' }}<span class="font-medium">{{ b.boss }}</span>
      </template>.
      Elsewhere it still meets No ex, No Stadium and 12+ Silver Ocean cards.
    </p>

    <div class="mt-4 grid gap-4 lg:grid-cols-[1fr_15rem] items-start">
      <div class="min-w-0 space-y-4">
        <!-- Cost -->
        <div class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm" data-testid="mission-deck-cost">
          <p class="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Free-to-play cost</p>
          <template v-if="cost">
            <p class="mt-0.5 text-gray-900">
              <strong class="text-base tabular-nums">{{ about(cost.scratch.packs) }} packs</strong> from scratch
              <span class="text-gray-600">({{ formatFreeTime(cost.scratch.packs) }}; 9 in 10 players need at most {{ about(cost.scratch.p90).replace('about ', '') }})</span>
            </p>
            <p class="mt-0.5 text-xs text-gray-600">
              <template v-if="bestPack">Best pack: {{ bestPack }}. </template>
              {{ cost.scratch.freeCopies }} of 20 copies are free (shop or missions).
              <template v-if="cost.scratch.estimated"> Silver Ocean pull rates are estimates.</template>
            </p>
            <template v-if="showMissing && cost.missing">
              <p v-if="cost.missingRows.length === 0" class="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 font-medium text-emerald-900">
                Your tracked cards cover this deck: you can build it now.
              </p>
              <div v-else class="mt-2 border-t border-gray-200 pt-2">
                <p class="text-gray-900">
                  <strong class="tabular-nums">{{ about(cost.missing.packs) }} packs</strong> for what your tracker is missing:
                </p>
                <p class="text-xs text-gray-700 mt-0.5">{{ cost.missingRows.map(r => `${r.name} ×${r.need}`).join(', ') }}</p>
                <p class="text-xs text-gray-500 mt-0.5">Assumes you have enough copies of cards you’ve tracked.</p>
              </div>
            </template>
            <p v-else class="mt-1 text-xs text-gray-500">
              Track your cards in the <RouterLink to="/tracker" class="text-blue-600 underline hover:text-blue-800">Tracker</RouterLink> (100+ cards) to see only what you’re missing.
            </p>
          </template>
          <p v-else class="mt-0.5 text-gray-500">{{ costError ? 'Couldn’t load card data for the cost.' : 'Working out the cost…' }}</p>
        </div>

        <!-- List -->
        <div>
          <template v-for="group in [{ label: 'Pokémon', list: pokemon }, { label: 'Trainers', list: trainers }]" :key="group.label">
            <h4 class="mt-3 first:mt-0 text-xs font-semibold text-gray-700">{{ group.label }} ({{ copies(group.list) }})</h4>
            <ul class="mt-1.5 grid grid-cols-4 sm:grid-cols-6 gap-2">
              <li v-for="r in group.list" :key="r.card.id">
                <component
                  :is="cardPath(r.card) ? RouterLink : 'div'"
                  v-bind="cardPath(r.card) ? { to: cardPath(r.card)!, title: `${r.card.name} (${r.card.id}) pack odds` } : { title: `${r.card.name} (${r.card.id}): free in the Shop` }"
                  class="group block"
                >
                  <div class="relative rounded-md overflow-hidden border border-gray-200 bg-gray-100" :class="cardPath(r.card) ? 'group-hover:ring-2 group-hover:ring-blue-400' : ''">
                    <img v-if="!r.card.promo" :src="imageUrl(r.card.id)" :alt="r.card.name" class="w-full aspect-[367/512] object-cover" loading="lazy" />
                    <div v-else class="aspect-[367/512] flex flex-col items-center justify-center gap-1 p-1 text-center text-[10px] leading-tight text-gray-600">
                      <span class="font-medium text-gray-800">{{ r.card.name }}</span>
                      <span>Promo-A</span>
                    </div>
                    <span class="absolute top-1 left-1 flex flex-col items-start gap-0.5">
                      <span v-if="isC2(r.card)" class="rounded bg-sky-700/90 px-1 text-[10px] font-semibold text-white">C2</span>
                      <span v-if="(freeById.get(r.card.id) ?? 0) > 0 || r.card.promo" class="rounded bg-emerald-700/90 px-1 text-[10px] font-semibold text-white">Free</span>
                    </span>
                    <span class="absolute bottom-1 right-1 rounded bg-gray-900/85 px-1.5 text-xs font-semibold text-white tabular-nums">×{{ r.copies }}</span>
                  </div>
                  <p class="mt-0.5 text-[11px] leading-tight text-gray-700 truncate">{{ r.card.name }}</p>
                  <p class="text-[10px] leading-tight text-gray-500 tabular-nums">
                    {{ r.card.id }}<span v-if="r.card.type" class="ml-1 rounded px-1" :class="TYPE_PILL[r.card.type]">{{ r.card.type }}</span>
                  </p>
                </component>
              </li>
            </ul>
          </template>
          <p class="mt-2 text-[11px] text-gray-500">
            <span class="font-semibold text-sky-800">C2</span> = counts toward 12+ Silver Ocean cards (this printing only).
            <span class="font-semibold text-emerald-800">Free</span> = Shop card or solo-mission reward right now (missions give 1 copy).
          </p>
        </div>

        <div class="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2.5 text-sm text-gray-800">
          <p class="text-[10px] font-semibold uppercase tracking-wide text-blue-800">How it plays</p>
          <p class="mt-0.5">{{ deck.strategy }}</p>
        </div>
      </div>

      <div class="lg:sticky lg:top-4">
        <DeckQr :payload="payload" :label="`Deck code QR for ${deck.name}`" :file-name="deckQrFileName(deck)" />
        <p class="mt-2 text-xs text-gray-700">
          <strong>How to scan:</strong> Build New › Scan Code in the game, or save the image and scan it on the same phone.
          Energy: <strong>{{ energyLabel(deck.energy) }}</strong>.
        </p>
      </div>
    </div>
  </article>
</template>
