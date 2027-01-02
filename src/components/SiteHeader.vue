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
      <!-- Five short tabs: one row from 360px up, with tighter padding and slightly smaller labels
           on phones. Below 360px they form two balanced rows (3 + 2). If a wider font makes the tabs
           overflow, they wrap instead of scrolling the page. Tabs share the row
           with the site name from md up: at 640px they'd squeeze the name onto three lines. -->
      <nav class="order-3 md:order-2 w-full md:w-auto md:shrink-0 grid grid-cols-6 min-[360px]:flex flex-wrap md:flex-nowrap items-center justify-center sm:justify-start gap-x-1 gap-y-1 min-[360px]:gap-x-0 sm:gap-x-1 text-[12px] min-[360px]:text-[13px] sm:text-sm font-medium md:mt-1">
        <RouterLink
          v-for="tab in TABS"
          :key="tab.key"
          :to="tab.to"
          class="col-span-2 [&:nth-child(n+4)]:col-span-3 min-[360px]:flex-auto sm:flex-none text-center px-1 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors"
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
