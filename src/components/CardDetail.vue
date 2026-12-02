<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Card } from '../types/card'
import { RARITY_LABELS, RARITY_COLORS, isMissionReward } from '../types/card'
import RarityBadge from './RarityBadge.vue'
import CardPlaceholder from './CardPlaceholder.vue'
import { cardImagePath } from '../utils/cardImage'

const props = defineProps<{ card: Card; collected?: boolean }>()
const emit = defineEmits<{ 'toggle-collected': [] }>()

// Same self-hosted images as the tracker: A1-036 → <base>/images/cards/A1/36.webp
const imageUrl = computed(() => `${import.meta.env.BASE_URL}${cardImagePath(props.card.id)}`)

const showModal = ref(false)
const loaded = ref(false)
// Set when the image is missing; the placeholder card stays visible as a fallback
const failed = ref(false)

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
      <CardPlaceholder v-if="!loaded" class="absolute inset-0" :title="failed ? 'Image not available' : undefined" />
      <!-- Collection badge: green if collected, gray if not; only shown when prop is provided -->
      <div
        v-if="collected !== undefined"
        class="absolute bottom-1.5 right-1.5 z-10 w-6 h-6 rounded-full flex items-center justify-center shadow-md cursor-pointer transition-colors"
        :class="collected ? 'bg-green-500 hover:bg-green-600' : 'bg-gray-400 hover:bg-gray-500 opacity-70 hover:opacity-100'"
        @click.stop="emit('toggle-collected')"
        :title="collected ? 'Mark as not collected' : 'Mark as collected'"
      >
        <svg class="w-3.5 h-3.5 text-white" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 8 6.5 11.5 13 4.5"/>
        </svg>
      </div>
      <img
        v-if="!failed"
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
      <h2 class="text-lg font-bold text-gray-900 leading-tight">{{ card.name }}</h2>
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
    </div>
  </div>
</template>
