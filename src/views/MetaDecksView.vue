<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watchEffect } from 'vue'
import { RouterLink } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { useMetaDecks } from '../composables/useMetaDecks'
import { useTracker } from '../composables/useTracker'
import { applyPageMeta } from '../utils/pageMeta'
import { INITIAL_META_DECKS_KEY, INITIAL_NOW_KEY } from '../utils/initialCard'
import { FREE_CARDS, metaDecksMeta, roundPacks } from '../utils/metaDecksMeta'
import {
  deckCost,
  formatUntil,
  freeCardLines,
  liveFreeCards,
  liveRentals,
  rentalForDeck,
  type DeckCost,
  type RentalEntry,
} from '../utils/deckCost'
import type { MetaDeck, MetaDeckKeyCard, MetaDeckListItem, MetaDeckOtherCard } from '../types/metaDeck'

// On a prerendered /meta-decks the deck list is inlined in the HTML (see
// utils/initialCard.ts), so the first render matches the static page.
const { payload, loading, loadError, fullDecks, fullError, loadFull } = useMetaDecks(inject(INITIAL_META_DECKS_KEY, null))
const expandedId = ref<string | null>(null)

// "Now" decides which free cards and rentals are live. The first render uses
// the build time (the prerender passes the same value), so it matches the
// static HTML; after mount it's the visitor's clock, so a page built before
// an expiry or a rental start corrects itself.
const now = shallowRef(new Date(inject(INITIAL_NOW_KEY, null) ?? __BUILD_TIME__))
// Tracked cards live in this browser (localStorage / account), never in the
// static HTML: only read after mount so the first render matches it.
const mounted = ref(false)
const { ownedIds } = useTracker()
const owned = computed(() => (mounted.value && ownedIds.value.size > 0 ? ownedIds.value : null))

const liveFree = computed(() => liveFreeCards(FREE_CARDS.freeCards, now.value))
const rentals = computed(() => liveRentals(FREE_CARDS.rentals, now.value))

interface DeckCosts {
  raw: DeckCost
  /** Free cards subtracted. */
  free: DeckCost
  /** Free cards and tracked cards subtracted; null without a collection. */
  mine: DeckCost | null
  freeLines: ReturnType<typeof freeCardLines>
  rental: RentalEntry | null
}

const costs = computed(() => {
  const map = new Map<string, DeckCosts>()
  const table = payload.value?.costTable
  if (!table) return map
  for (const deck of payload.value!.decks) {
    if (!deck.buildList?.length) continue
    const free = deckCost(deck.buildList, table, { free: liveFree.value })
    map.set(deck.id, {
      raw: deckCost(deck.buildList, table),
      free,
      mine: owned.value ? deckCost(deck.buildList, table, { free: liveFree.value, owned: owned.value }) : null,
      freeLines: freeCardLines(free),
      rental: rentalForDeck(deck.highlightCards, rentals.value),
    })
  }
  return map
})

function costOf(deck: MetaDeckListItem): DeckCosts | null {
  return costs.value.get(deck.id) ?? null
}

function formatPackCount(n: number): string {
  if (!isFinite(n)) return '—'
  return `~${roundPacks(n).toLocaleString('en-US')}`
}

function formatPoints(n: number): string {
  return n.toLocaleString('en-US')
}

const decks = computed(() => payload.value?.decks ?? [])
const rankedDecks = computed(() => decks.value.filter((d) => d.meetsSampleGate))
const lowSampleDecks = computed(() => decks.value.filter((d) => !d.meetsSampleGate))
const bannerError = computed(() => payload.value?.error ?? loadError.value)

const rankMinGames = computed(() => payload.value?.rankMinGames ?? 25)
const rankMinEntries = computed(() => payload.value?.rankMinEntries ?? 5)
const windowDays = computed(() => payload.value?.sampleWindowDays ?? 7)

function formatPct(rate: number | null, digits = 1): string {
  if (rate == null || Number.isNaN(rate)) return '—'
  return `${(rate * 100).toFixed(digits).replace(/\.0$/, '')}%`
}

// Fixed locale and time zone: the prerendered HTML and the browser must
// print the same date, or the static-to-live swap would change the text.
function formatFetched(iso: string | undefined): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })
  } catch {
    return iso
  }
}

function cardImageUrl(card: MetaDeckKeyCard | MetaDeckOtherCard): string | null {
  if (card.imageSet == null || card.imageNum == null) return null
  return `${import.meta.env.BASE_URL}images/cards/${card.imageSet}/${card.imageNum}.webp`
}

/** Full stats for an expanded deck (matchups, other cards); null until meta-decks.json has loaded. */
function fullDeck(id: string): MetaDeck | null {
  return fullDecks.value?.get(id) ?? null
}

function toggleExpand(id: string) {
  expandedId.value = expandedId.value === id ? null : id
  if (expandedId.value) void loadFull()
}

function formatMatchupLine(rows: MetaDeck['matchups']['favorable']) {
  return rows
    .map((m) => `${m.opponentName} ${formatPct(m.winRate)} · n=${m.games}`)
    .join(' · ')
}

// Fetch the expanded-view details in the background so opening a deck is instant.
onMounted(() => {
  now.value = new Date()
  mounted.value = true
  void loadFull()
})

watchEffect(() => {
  applyPageMeta(metaDecksMeta(payload.value, now.value))
})

const STAT_SITES = [
  { label: 'PocketMeta tier list', href: 'https://tcgpocketmeta.com/tier-list' },
  { label: 'PokéBase', href: 'https://pokebase.app/pokemon-tcg-pocket/decks' },
]
const SOURCES = [
  { label: 'Bulbapedia: Missions', href: 'https://bulbapedia.bulbagarden.net/wiki/Mission_(TCG_Pocket)' },
  { label: 'Bulbapedia: Promo-A shop cards', href: 'https://bulbapedia.bulbagarden.net/wiki/Promo-A_(TCG_Pocket)' },
  { label: 'Pokémon: rental decks FAQ', href: 'https://support.pokemon.com/hc/en-us/articles/30330309361172-Pok%C3%A9mon-TCG-Pocket-Gameplay-FAQ' },
]
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <SiteHeader active="meta" subtitle="What each meta deck really costs to build, free cards included." />

    <main class="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
        <h1 class="text-xl sm:text-2xl font-bold text-gray-900">Meta Decks: True F2P Cost to Build</h1>
        <p class="text-sm text-gray-600 mt-1">
          What each Pokémon TCG Pocket meta deck really costs a free-to-play player: the packs to open for
          the cards you can't get for free, with the free mission and shop cards already taken off.
        </p>
        <p class="text-xs text-gray-500 mt-1">
          Decks from the last {{ windowDays }} days of public
          <a
            href="https://play.limitlesstcg.com/decks?game=pocket"
            target="_blank"
            rel="noopener"
            class="text-blue-600 underline hover:text-blue-800"
          >Limitless Play</a>
          events (CUSTOM excluded). For win rates and tiers, see
          <template v-for="(site, i) in STAT_SITES" :key="site.href">
            <a :href="site.href" target="_blank" rel="noopener" class="text-blue-600 underline hover:text-blue-800">{{ site.label }}</a>{{ i < STAT_SITES.length - 1 ? ' or ' : '.' }}
          </template>
        </p>
        <p
          v-if="payload && !loading"
          class="text-xs text-gray-500 mt-2"
        >
          {{ payload.tournamentCount }} tournaments ·
          {{ payload.totalDeckEntries }} lists ·
          Ranked when ≥{{ rankMinGames }} games &amp; ≥{{ rankMinEntries }} lists ·
          Updated {{ formatFetched(payload.fetchedAt) }}
        </p>
        <details class="mt-2 text-xs text-gray-600 group">
          <summary class="cursor-pointer select-none text-blue-700 font-medium">How we count</summary>
          <div class="mt-2 space-y-1.5">
            <p>
              <strong>Deck list:</strong> every card in at least half of the deck's tournament lists, at its usual copy count (1–2), up to 20 cards.
            </p>
            <p>
              <strong>Packs:</strong> the fewest packs, split over the boosters the cards come from, for a 50% chance to own
              every copy still needed (the median, same pull rates as the rest of this site). Half of players need fewer, half more.
              <strong>Pack points:</strong> buying those copies with pack points instead (earned 5 per pack of that set).
              <strong>Best pack:</strong> the booster most of those packs go to.
            </p>
            <p>
              <strong>Free cards</strong> are only cards you keep: solo battle mission rewards while they run, and Promo-A
              cards from the shop (2 Shop Tickets each). Mission cards stop counting after their end date; Trainer cards count
              in any printing. Promo packs (random card) and rental decks (you don't keep the cards) are not subtracted.
              Free-card list checked {{ formatFetched(FREE_CARDS.checked) }}.
            </p>
            <p>
              <strong>Your cost</strong> uses the cards in your tracker. It records whether you have a card, not how many, so we count one copy.
            </p>
            <p>
              Sources:
              <template v-for="(src, i) in SOURCES" :key="src.href">
                <a :href="src.href" target="_blank" rel="noopener" class="text-blue-600 underline hover:text-blue-800">{{ src.label }}</a>{{ i < SOURCES.length - 1 ? ' · ' : '' }}
              </template>
            </p>
          </div>
        </details>
      </div>

      <div
        v-if="bannerError"
        class="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm px-4 py-3"
        role="status"
      >
        {{ bannerError }}
      </div>

      <div v-if="loading" class="text-center text-gray-500 py-16 text-sm">
        Loading meta deck data…
      </div>

      <div
        v-else-if="decks.length === 0"
        class="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-gray-500 text-sm"
      >
        No meta deck data available yet. Check back after the next data refresh.
      </div>

      <template v-else>
        <section class="space-y-2">
          <h2 class="text-sm font-semibold text-gray-700 px-1">Meta decks and what they cost to build</h2>
          <div class="space-y-2">
            <article
              v-for="deck in rankedDecks"
              :key="deck.id"
              class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
            >
              <div class="flex items-stretch">
              <!-- Key cards link to their odds pages; the rest of the row expands the deck. -->
              <div class="flex gap-1.5 shrink-0 pl-3 sm:pl-4 pt-3 items-center">
                <component
                  :is="card.path ? RouterLink : 'div'"
                  v-for="(card, i) in deck.highlightCards"
                  :key="`${deck.id}-${i}`"
                  v-bind="card.path ? { to: card.path, title: `${card.name} pack odds` } : {}"
                  class="block w-10 sm:w-14 rounded-md overflow-hidden border border-gray-200 bg-gray-100 shadow-sm"
                  :class="card.path ? 'hover:ring-2 hover:ring-blue-400' : ''"
                >
                  <img
                    v-if="cardImageUrl(card)"
                    :src="cardImageUrl(card)!"
                    :alt="card.name"
                    class="w-full aspect-[367/512] object-cover"
                    loading="lazy"
                  />
                  <div
                    v-else
                    class="aspect-[367/512] flex items-center justify-center text-[8px] text-gray-400 px-0.5 text-center leading-tight"
                  >
                    {{ card.name }}
                  </div>
                </component>
              </div>
              <button
                type="button"
                class="flex-1 min-w-0 text-left px-3 pt-3 pb-1 sm:px-4 hover:bg-gray-50/80 transition-colors"
                :aria-expanded="expandedId === deck.id"
                @click="toggleExpand(deck.id)"
              >
                <div class="flex items-start justify-between gap-2">
                  <h3 class="font-semibold text-gray-900 truncate">{{ deck.name }}</h3>
                  <span
                    class="text-gray-400 shrink-0 text-xs"
                    aria-hidden="true"
                  >{{ expandedId === deck.id ? '▲' : '▼' }}</span>
                </div>
                <p class="text-[11px] text-gray-400 tabular-nums">
                  Win rate {{ formatPct(deck.winRate) }} · play share {{ formatPct(deck.playShare) }} · {{ deck.games }} games
                </p>
              </button>
              </div>
              <!-- Full width under the key cards, so phones get the whole row for the numbers. -->
              <div v-if="costOf(deck)" class="px-3 sm:px-4 pb-3">
                <dl class="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">True F2P cost</dt>
                    <dd class="tabular-nums">
                      <span class="font-bold text-gray-900 text-sm">{{ formatPackCount(costOf(deck)!.free.packs) }} packs</span>
                      <span class="block text-gray-500">or {{ formatPoints(costOf(deck)!.free.points) }} pack points</span>
                    </dd>
                  </div>
                  <div>
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">All from packs</dt>
                    <dd class="tabular-nums text-gray-500">
                      <span class="line-through decoration-gray-300">{{ formatPackCount(costOf(deck)!.raw.packs) }} packs</span>
                      <span class="block">or {{ formatPoints(costOf(deck)!.raw.points) }} pack points</span>
                    </dd>
                  </div>
                  <div>
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Best pack</dt>
                    <dd class="text-gray-900">
                      <template v-if="costOf(deck)!.free.bestPack">
                        {{ costOf(deck)!.free.bestPack!.label }}
                        <span class="block text-gray-500 tabular-nums">{{ formatPackCount(costOf(deck)!.free.bestPack!.packs) }} of the packs</span>
                      </template>
                      <template v-else>Nothing left to pull</template>
                    </dd>
                  </div>
                  <!-- Same two-line height with or without a collection: no shift after mount. -->
                  <div>
                    <dt class="text-gray-500 uppercase tracking-wide text-[10px]">Your cost</dt>
                    <dd v-if="costOf(deck)!.mine" class="tabular-nums">
                      <span class="font-semibold text-gray-900">{{ formatPackCount(costOf(deck)!.mine!.packs) }} packs</span>
                      <span class="block text-gray-500">missing cards only</span>
                    </dd>
                    <dd v-else class="text-gray-500">
                      <RouterLink to="/tracker" class="text-blue-600 underline hover:text-blue-800">Track your cards</RouterLink>
                      <span class="block">for a missing-only cost</span>
                    </dd>
                  </div>
                </dl>
                <div v-if="costOf(deck)!.freeLines.length || costOf(deck)!.rental" class="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <span
                    v-if="costOf(deck)!.rental"
                    class="inline-flex flex-wrap items-center gap-x-1 rounded-md bg-violet-50 border border-violet-200 text-violet-900 px-1.5 py-0.5"
                    :title="`${costOf(deck)!.rental!.deck}: rental deck available, unlimited uses until ${formatUntil(costOf(deck)!.rental!.end)}, you don't keep the cards`"
                  >
                    <strong>Try it free: rental</strong>
                    <span>{{ costOf(deck)!.rental!.deck }} · unlimited uses until {{ formatUntil(costOf(deck)!.rental!.end) }}, you don't keep the cards</span>
                  </span>
                  <span v-if="costOf(deck)!.freeLines.length" class="inline-flex flex-wrap items-center gap-x-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 px-1.5 py-0.5">
                    <strong>Free cards</strong>
                    <template v-for="(line, i) in costOf(deck)!.freeLines" :key="line.name">
                      <span>{{ line.name }} ×{{ line.copies }} ({{ line.source }}{{ line.until === 'permanent' ? '' : `, until ${line.until}` }}){{ i < costOf(deck)!.freeLines.length - 1 ? ' ·' : '' }}</span>
                    </template>
                  </span>
                </div>
                <p v-if="costOf(deck)!.free.notInPacks.length" class="mt-1 text-[11px] text-gray-400">
                  Not in any booster, not counted: {{ costOf(deck)!.free.notInPacks.map(r => `${r.name} ×${r.need}`).join(', ') }}
                </p>
              </div>

              <div
                v-if="expandedId === deck.id"
                class="border-t border-gray-100 px-4 py-4 space-y-4 bg-gray-50/50"
              >
                <p v-if="!fullDeck(deck.id)" class="text-xs text-gray-400">{{ fullError ?? 'Loading deck details…' }}</p>
                <template v-else>
                <p class="text-xs text-gray-500">
                  {{ deck.deckEntries }} lists ·
                  Consistency {{ deck.consistencyScore ?? '—' }}<span v-if="deck.consistencyScore != null">/100</span> ·
                  Brick risk proxy {{ deck.brickRiskScore ?? '—' }}<span v-if="deck.brickRiskScore != null">/100</span>
                  <span v-if="deck.consistencyScore != null"> · {{ deck.consistencySample }} pilots</span>
                </p>

                <div v-if="fullDeck(deck.id)!.matchups.hasData">
                  <h4 class="text-xs font-semibold text-gray-700 mb-1">Matchup bias</h4>
                  <p v-if="fullDeck(deck.id)!.matchups.favorable.length" class="text-xs text-gray-700">
                    <span class="text-green-700 font-medium">Favors </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.favorable) }}
                  </p>
                  <p v-if="fullDeck(deck.id)!.matchups.unfavorable.length" class="text-xs text-gray-700 mt-1">
                    <span class="text-red-700 font-medium">Struggles </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.unfavorable) }}
                  </p>
                </div>
                <p v-else class="text-xs text-gray-400">Not enough paired games for matchup bias (5+ per pairing).</p>

                <div v-if="fullDeck(deck.id)!.otherCards.length">
                  <h4 class="text-xs font-semibold text-gray-700 mb-2">Other cards in lists</h4>
                  <p class="text-[10px] text-gray-400 mb-2">% of lists that included the card · average copies when present.</p>
                  <ul class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    <li
                      v-for="card in fullDeck(deck.id)!.otherCards.slice(0, 16)"
                      :key="`${deck.id}-${card.name}-${card.category}`"
                      class="flex gap-2 items-center bg-white rounded-lg border border-gray-200 p-1.5"
                    >
                      <div class="w-10 shrink-0 rounded overflow-hidden border border-gray-100 bg-gray-100">
                        <img
                          v-if="cardImageUrl(card)"
                          :src="cardImageUrl(card)!"
                          :alt="card.name"
                          class="w-full aspect-[367/512] object-cover"
                          loading="lazy"
                        />
                        <div
                          v-else
                          class="aspect-[367/512] flex items-center justify-center text-[7px] text-gray-400 p-0.5 text-center"
                        >
                          {{ card.name }}
                        </div>
                      </div>
                      <div class="min-w-0 text-[10px] leading-snug">
                        <p class="font-medium text-gray-800 truncate">{{ card.name }}</p>
                        <p class="text-gray-500">{{ Math.round(card.listRate * 100) }}% · ~{{ card.avgCount.toFixed(1) }}</p>
                      </div>
                    </li>
                  </ul>
                </div>
                </template>
              </div>
            </article>
          </div>
        </section>

        <section v-if="lowSampleDecks.length" class="space-y-2 pt-4">
          <h2 class="text-sm font-semibold text-gray-500 px-1">
            Insufficient sample (&lt;{{ rankMinGames }} games or &lt;{{ rankMinEntries }} lists)
          </h2>
          <div class="space-y-2 opacity-90">
            <article
              v-for="deck in lowSampleDecks"
              :key="deck.id"
              class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
            >
              <div class="flex items-stretch">
              <div class="flex gap-1 shrink-0 pl-3 py-2 items-center">
                <component
                  :is="card.path ? RouterLink : 'div'"
                  v-for="(card, i) in deck.highlightCards"
                  :key="`${deck.id}-low-${i}`"
                  v-bind="card.path ? { to: card.path, title: `${card.name} pack odds` } : {}"
                  class="block w-10 rounded overflow-hidden border border-gray-200"
                >
                  <img
                    v-if="cardImageUrl(card)"
                    :src="cardImageUrl(card)!"
                    :alt="card.name"
                    class="w-full aspect-[367/512] object-cover"
                    loading="lazy"
                  />
                </component>
              </div>
              <button
                type="button"
                class="flex-1 min-w-0 text-left px-3 py-2 flex gap-3 items-center hover:bg-gray-50/80"
                :aria-expanded="expandedId === deck.id"
                @click="toggleExpand(deck.id)"
              >
                <div class="flex-1 min-w-0 text-sm">
                  <p class="font-medium text-gray-800 truncate">{{ deck.name }}</p>
                  <p class="text-xs text-gray-500 tabular-nums">
                    <template v-if="costOf(deck)">
                      <span class="font-semibold text-gray-800">{{ formatPackCount(costOf(deck)!.free.packs) }} packs</span>
                      true F2P cost ·
                    </template>
                    {{ formatPct(deck.winRate) }} win · {{ deck.games }}g · {{ deck.deckEntries }} lists
                  </p>
                </div>
              </button>
              </div>
              <div
                v-if="expandedId === deck.id"
                class="border-t border-gray-100 px-4 py-3 text-xs text-gray-600 bg-gray-50/50 space-y-2"
              >
                <p v-if="!fullDeck(deck.id)" class="text-gray-400">{{ fullError ?? 'Loading deck details…' }}</p>
                <template v-else>
                <div v-if="fullDeck(deck.id)!.matchups.hasData">
                  <p v-if="fullDeck(deck.id)!.matchups.favorable.length">
                    <span class="text-green-700 font-medium">Favors </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.favorable) }}
                  </p>
                  <p v-if="fullDeck(deck.id)!.matchups.unfavorable.length" class="mt-1">
                    <span class="text-red-700 font-medium">Struggles </span>{{ formatMatchupLine(fullDeck(deck.id)!.matchups.unfavorable) }}
                  </p>
                </div>
                <ul v-if="fullDeck(deck.id)!.otherCards.length" class="grid grid-cols-2 gap-1 text-[10px]">
                  <li v-for="card in fullDeck(deck.id)!.otherCards.slice(0, 8)" :key="card.name">
                    {{ card.name }} ({{ Math.round(card.listRate * 100) }}%)
                  </li>
                </ul>
                </template>
              </div>
            </article>
          </div>
        </section>
      </template>

      <p class="text-xs text-center text-gray-400">
        Tournament data ©
        <a href="https://limitlesstcg.com/" target="_blank" rel="noopener" class="underline hover:text-gray-600">Limitless TCG</a>.
        Not affiliated with The Pokémon Company.
      </p>
    </main>

    <SiteFooter />
  </div>
</template>
