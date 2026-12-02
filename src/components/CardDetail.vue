<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Card } from '../types/card'
import { RARITY_LABELS, RARITY_COLORS, isMissionReward } from '../types/card'
import RarityBadge from './RarityBadge.vue'
import CardPlaceholder from './CardPlaceholder.vue'
import { cardImagePath } from '../utils/cardImage'

// headingLevel 1 on the card odds page (App.vue), where the card name is the page's H1.
const props = withDefaults(defineProps<{ card: Card; collected?: boolean; headingLevel?: 1 | 2 }>(), { headingLevel: 2 })
const emit = defineEmits<{ 'toggle-collected': [] }>()

// Same self-hosted images as the tracker: A1-036 → <base>/images/cards/A1/36.webp
const imageUrl = computed(() => `${import.meta.env.BASE_URL}${cardImagePath(props.card.id)}`)

// The placeholder is a drawn fake card with dummy attack text. Keep it out of
// the prerendered HTML (crawlers would index that text on every card page):
// it only appears once mounted. The prerender and the client's first render
// both lack it, so the static-to-live swap is still identical.
const mounted = ref(false)

const showModal = ref(false)
// Starts true so the prerendered HTML has a plain visible <img> (no opacity-0,
// which would hide it with JS off). The client's first render matches that;
// onMounted then checks the real element: if the image hasn't finished
// loading it switches to placeholder + fade-in, before the first paint, so
// nothing visible flips. Changing card resets it to false as before.
const loaded = ref(true)
// Set when the image is missing; the placeholder card stays visible as a fallback
const failed = ref(false)
const imgEl = ref<HTMLImageElement | null>(null)

onMounted(() => {
  mounted.value = true
  const img = imgEl.value
  if (img && !(img.complete && img.naturalWidth > 0)) loaded.value = false
})

watch(() => props.card.id, () => {
  loaded.value = false
  failed.value = false
  showModal.value = false
})

function openModal() {
  if (loaded.value) showModal.value = true
}
</script>

<template>
  <div class="flex gap-4">
    <!-- Card image -->
    <div
      class="relative shrink-0 w-28 sm:w-32 aspect-367/512 rounded-lg overflow-hidden border border-gray-200 bg-gray-100"
      :class="{ 'cursor-zoom-in': loaded }"
      @click="openModal"
    >
      <CardPlaceholder v-if="mounted && !loaded" class="absolute inset-0" :title="failed ? 'Image not available' : undefined" />
      <!-- Owned indicator only (not a control): the button next to the card info toggles it. -->
      <div
        v-if="collected"
        class="pointer-events-none absolute bottom-1.5 right-1.5 z-10 w-5 h-5 rounded-full flex items-center justify-center shadow bg-green-500"
        aria-hidden="true"
      >
        <svg class="w-3 h-3 text-white" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 8 6.5 11.5 13 4.5"/>
        </svg>
      </div>
      <img
        v-if="!failed"
        ref="imgEl"
        :key="imageUrl"
        :src="imageUrl"
        :alt="card.name"
        loading="lazy"
        decoding="async"
        width="367"
        height="512"
        class="absolute inset-0 w-full h-full object-cover block transition-opacity duration-200"
        :class="{ 'opacity-0': !loaded }"
        @load="loaded = true"
        @error="failed = true"
      />
    </div>

    <!-- Fullsize modal -->
    <Teleport to="body">
      <div
        v-if="showModal && loaded"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
        @click="showModal = false"
      >
        <img
          :src="imageUrl"
          :alt="card.name"
          class="max-h-[90vh] max-w-[90vw] rounded-xl shadow-2xl"
          @click.stop
        />
      </div>
    </Teleport>

    <!-- Card info -->
    <div class="min-w-0 flex flex-col justify-center">
      <component :is="headingLevel === 1 ? 'h1' : 'h2'" class="text-lg font-bold text-gray-900 leading-tight">{{ card.name }}</component>
      <p class="text-sm text-gray-500 mt-0.5">
        {{ card.setName }} · {{ isMissionReward(card) ? 'Mission reward' : `${card.pack} pack` }}
      </p>
      <span
        class="mt-2 inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-0.5 text-xs font-medium"
        :class="RARITY_COLORS[card.rarity]"
      >
        <RarityBadge :rarity="card.rarity" />
        {{ RARITY_LABELS[card.rarity] }}
      </span>
      <p v-if="!isMissionReward(card)" class="mt-1 text-xs text-gray-400">{{ card.poolSize }} cards at this rarity in this pack</p>
      <!-- Collection toggle. Same handler as before (toggle-collected → source 'panel'). -->
      <button
        type="button"
        :aria-pressed="collected"
        class="mt-3 self-start inline-flex items-center justify-center gap-1.5 min-h-10 min-w-[11.5rem] px-3 py-2 rounded-lg border text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-blue-400"
        :class="collected
          ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
          : 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'"
        @click="emit('toggle-collected')"
      >
        <svg v-if="collected" class="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="3 8 6.5 11.5 13 4.5"/>
        </svg>
        <span v-else aria-hidden="true" class="text-base leading-none">+</span>
        {{ collected ? 'In my collection' : 'Add to my collection' }}
      </button>
    </div>
  </div>
</template>
