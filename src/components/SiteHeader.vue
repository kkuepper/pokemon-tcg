<script setup lang="ts">
import AuthButton from './AuthButton.vue'

// Shared header for the odds, tracker, meta-decks and step-up missions views. The site name is
// not a heading: each page's own content carries its single H1.
defineProps<{ active: 'odds' | 'tracker' | 'meta' | 'missions' | 'limited'; subtitle?: string }>()

const TABS = [
  { key: 'tracker', to: '/tracker', label: 'Tracker' },
  { key: 'meta', to: '/meta-decks', label: 'Meta Decks' },
  { key: 'limited', to: '/limited-battles', label: 'Limited' },
  { key: 'missions', to: '/step-up-missions', label: 'Step-Up' },
  { key: 'odds', to: '/', label: 'Pack Odds' },
] as const
</script>

<template>
  <header class="bg-white border-b border-gray-200 shadow-sm">
    <div class="max-w-6xl mx-auto px-4 py-3 sm:py-4 flex flex-wrap md:flex-nowrap items-start justify-between gap-x-4 gap-y-2">
      <div class="order-1 md:mr-auto">
        <p class="text-lg sm:text-xl font-bold text-gray-900">
          <RouterLink to="/" class="hover:text-blue-600 transition-colors">
            Pokémon TCG Pocket Odds
          </RouterLink>
        </p>
        <p v-if="subtitle" class="hidden sm:block text-sm text-gray-500 mt-0.5">{{ subtitle }}</p>
      </div>
      <!-- Four short tabs in one row down to a 320px phone: below 360px the labels drop to 13px
           with tighter padding and no gap (280px of tabs in the 288px row; if a wider font still
           overflows, the tabs wrap to a second row instead of scrolling the page). Tabs share the row
           with the site name from md up: at 640px they'd squeeze the name onto three lines. -->
      <nav class="order-3 md:order-2 w-full md:w-auto md:shrink-0 flex flex-wrap md:flex-nowrap items-center justify-between min-[360px]:justify-start gap-0 min-[360px]:gap-0.5 sm:gap-1 text-[13px] min-[360px]:text-sm font-medium md:mt-1">
        <RouterLink
          v-for="tab in TABS"
          :key="tab.key"
          :to="tab.to"
          class="px-1.5 min-[360px]:px-2 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors"
          :class="tab.key === active ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'"
        >{{ tab.label }}</RouterLink>
      </nav>
      <!-- Fixed-size slot: the button only appears once Firebase auth has
           resolved (never in the prerendered HTML), so reserving its space
           keeps the header from shifting. Beside the site name below md. -->
      <div class="order-2 md:order-3 h-8 min-w-[5.5rem] shrink-0 flex justify-end md:mt-1">
        <AuthButton />
      </div>
    </div>
  </header>
</template>
