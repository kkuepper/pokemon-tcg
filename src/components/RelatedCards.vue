<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import posthog from 'posthog-js'
import { RARITY_LABELS, type Card } from '../types/card'
import { cardImagePath } from '../utils/cardImage'
import { cardToSlug } from '../utils/slug'
import { relatedCards, type RelatedGroup } from '../utils/relatedCards'
import RarityBadge from './RarityBadge.vue'

// Other versions and the evolution line of the selected card. Renders nothing
// while cards.json loads (so the prerendered page matches the first client
// render) and for a card without related cards.
const props = defineProps<{
  card: Card
  cards: Card[]
  isOwned: (id: string) => boolean
  /** Link each card to its odds page. Otherwise a click only emits `select`. */
  links?: boolean
}>()
const emit = defineEmits<{ select: [card: Card] }>()

/** One row of thumbnails per card name; the rest opens on request. */
const PER_ROW = 5
/** Names per section before "Show more" (Eevee has 16 evolutions). On phones the search and simulator follow the list. */
const MAX_NAMES = 5

const sections = computed(() => {
  const { versions, evolutions } = relatedCards(props.card, props.cards)
  return [
    { title: 'Other versions', groups: versions },
    { title: 'Evolution line', groups: evolutions },
  ].filter(section => section.groups.length > 0)
})

const expanded = ref(new Set<string>())
const expandedSections = ref(new Set<string>())
watch(() => props.card.id, () => {
  expanded.value = new Set()
  expandedSections.value = new Set()
})

type Section = (typeof sections.value)[number]

function shownGroups({ title, groups }: Section): RelatedGroup[] {
  return expandedSections.value.has(title) || groups.length <= MAX_NAMES ? groups : groups.slice(0, MAX_NAMES - 1)
}

function hiddenCount(group: RelatedGroup): number {
  if (expanded.value.has(group.name) || group.cards.length <= PER_ROW) return 0
  return group.cards.length - (PER_ROW - 1) // the last spot is the "+N" button
}

function shownCards(group: RelatedGroup): Card[] {
  return group.cards.slice(0, group.cards.length - hiddenCount(group))
}

function cardLabel(card: Card): string {
  return `${card.name}, ${RARITY_LABELS[card.rarity]}, ${card.setName}${props.isOwned(card.id) ? ', in your collection' : ''}`
}

// Card art that isn't published yet: show the card number instead.
const missingImages = ref(new Set<string>())

function onSelect(card: Card) {
  posthog.capture('card_selected', {
    card_id: card.id,
    card_name: card.name,
    rarity: card.rarity,
    set: card.set,
    pack: card.pack,
    per_pack_rate: card.perPackRate,
    source: 'related',
  })
  emit('select', card)
}

const base = import.meta.env.BASE_URL
</script>

<template>
  <section v-if="sections.length" class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-4" aria-label="Related cards">
    <div v-for="section in sections" :key="section.title" class="space-y-3">
      <h3 class="text-sm font-semibold text-gray-700 uppercase tracking-wide">{{ section.title }}</h3>
      <div v-for="group in shownGroups(section)" :key="group.name">
        <p class="mb-1 text-sm font-medium text-gray-800">
          {{ group.name }} <span class="font-normal text-xs text-gray-400">{{ group.cards.length }}</span>
        </p>
        <ul class="grid grid-cols-5 gap-1.5">
          <li v-for="c in shownCards(group)" :key="c.id" class="min-w-0">
            <component
              :is="links ? RouterLink : 'button'"
              v-bind="links ? { to: `/${cardToSlug(c)}` } : { type: 'button' }"
              class="group block w-full rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              :title="cardLabel(c)"
              :aria-label="cardLabel(c)"
              @click="onSelect(c)"
            >
              <span class="relative flex items-center justify-center aspect-367/512 overflow-hidden rounded border border-gray-200 bg-gray-100 group-hover:border-blue-400">
                <span v-if="missingImages.has(c.id)" class="text-sm font-medium text-gray-400">{{ parseInt(c.id.split('-')[1], 10) }}</span>
                <img
                  v-else
                  :src="`${base}${cardImagePath(c.id)}`"
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width="367"
                  height="512"
                  class="h-full w-full object-cover"
                  @error="missingImages.add(c.id)"
                />
                <span v-if="isOwned(c.id)" class="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-green-500 shadow">
                  <svg class="h-2.5 w-2.5 text-white" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 8 6.5 11.5 13 4.5"/>
                  </svg>
                </span>
              </span>
              <span class="mt-0.5 flex h-4 items-center justify-center"><RarityBadge :rarity="c.rarity" /></span>
              <span class="block text-center text-xs leading-tight text-gray-500">{{ c.set }}</span>
            </component>
          </li>
          <li v-if="hiddenCount(group)" class="min-w-0">
            <button
              type="button"
              class="flex w-full items-center justify-center aspect-367/512 rounded border border-dashed border-gray-300 text-sm font-medium text-gray-500 hover:border-blue-400 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              :aria-label="`Show ${hiddenCount(group)} more ${group.name} cards`"
              @click="expanded.add(group.name)"
            >+{{ hiddenCount(group) }}</button>
          </li>
        </ul>
      </div>
      <button
        v-if="shownGroups(section).length < section.groups.length"
        type="button"
        class="w-full rounded-lg border border-gray-200 py-2 text-sm font-medium text-gray-600 hover:border-blue-400 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        @click="expandedSections.add(section.title)"
      >Show {{ section.groups.length - shownGroups(section).length }} more Pokémon</button>
    </div>
  </section>
</template>
